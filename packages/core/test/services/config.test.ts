import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as config from '../../src/services/config';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());
const actor: Actor = { source: 'dashboard', discordUserId: 'admin' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({ ownerId: 'o', botId: 'b', channels: [{ id: '11111', name: 'logs', type: 'text' }] });
  const events: string[] = [];
  const bus = new EventBus();
  bus.onAny((e) => void events.push(e.type));
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: gw,
    bus,
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date('2026-03-01T12:00:00Z'),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, events };
}

describe('configuration', () => {
  it('renvoie des valeurs par défaut sûres (présence désactivée, messages non journalisés)', async () => {
    const { ctx } = makeCtx();
    const cfg = await config.getConfig(ctx, actor);
    expect(cfg.bot.enablePresence).toBe(true);
    expect(cfg.logging.logMessages).toBe(false);
  });

  it('refuse un patch invalide', async () => {
    const { ctx } = makeCtx();
    await expect(config.updateConfig(ctx, actor, 'logging', { retentionDays: -3 })).rejects.toBeInstanceOf(ValidationError);
    await expect(config.updateConfig(ctx, actor, 'logging', 'nope')).rejects.toBeInstanceOf(ValidationError);
    await expect(config.updateConfig(ctx, actor, 'inconnu' as 'logging', {})).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse un salon inexistant sur Discord', async () => {
    const { ctx } = makeCtx();
    await expect(config.updateConfig(ctx, actor, 'logging', { channels: { ban: '99999' } })).rejects.toBeInstanceOf(ValidationError);
  });

  it('enregistre, audite avant/après et émet config.changed', async () => {
    const { ctx, events } = makeCtx();
    const next = await config.updateConfig(ctx, actor, 'logging', { channels: { ban: '11111' }, logMessages: true });
    expect(next.channels.ban).toBe('11111');
    expect((await config.loadModuleConfig(ctx, 'logging')).logMessages).toBe(true);
    const row = await db.prisma.auditLog.findFirstOrThrow({ where: { action: 'config.update.logging' } });
    expect((row.before as { logMessages: boolean }).logMessages).toBe(false);
    expect((row.after as { logMessages: boolean }).logMessages).toBe(true);
    expect(events).toContain('config.changed');
  });

  it('un patch partiel conserve les autres champs', async () => {
    const { ctx } = makeCtx();
    await config.updateConfig(ctx, actor, 'logging', { retentionDays: 30 });
    await config.updateConfig(ctx, actor, 'logging', { logMessages: true });
    expect((await config.loadModuleConfig(ctx, 'logging')).retentionDays).toBe(30);
  });

  it('refuse l’écriture sans permission, et la lecture sans config.read', async () => {
    const { ctx } = makeCtx(['config.read']);
    await expect(config.updateConfig(ctx, actor, 'logging', { enabled: false })).rejects.toBeInstanceOf(ForbiddenError);
    const none = makeCtx([]);
    await expect(config.getConfig(none.ctx, actor)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('le module bot exige bot.settings', async () => {
    const { ctx } = makeCtx(['config.write']);
    await expect(config.updateConfig(ctx, actor, 'bot', { enablePresence: true })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('un module désactivé est refusé par assertModuleEnabled', async () => {
    const { ctx } = makeCtx();
    await config.updateConfig(ctx, actor, 'logging', { enabled: false });
    await expect(config.assertModuleEnabled(ctx, 'logging')).rejects.toBeInstanceOf(ValidationError);
  });
  it('motifs prédéfinis : vides par défaut, nettoyés, limités à 25', async () => {
    const { ctx } = makeCtx();
    expect((await config.loadModuleConfig(ctx, 'moderation')).reasonPresets).toEqual([]);
    await config.updateConfig(ctx, actor, 'moderation', { reasonPresets: ['  Spam  ', 'Insultes'] });
    expect((await config.loadModuleConfig(ctx, 'moderation')).reasonPresets).toEqual(['Spam', 'Insultes']);
    await expect(config.updateConfig(ctx, actor, 'moderation', { reasonPresets: Array.from({ length: 26 }, (_, i) => `m${i}`) })).rejects.toBeInstanceOf(ValidationError);
    await expect(config.updateConfig(ctx, actor, 'moderation', { reasonPresets: ['x'.repeat(101)] })).rejects.toBeInstanceOf(ValidationError);
  });
  it('export puis import : restaure une configuration, journalise et ne touche à rien si identique', async () => {
    const { ctx } = makeCtx();
    await config.updateConfig(ctx, actor, 'moderation', { reasonPresets: ['Spam'], warnExpiryDays: 30 });
    const bundle = await config.exportConfig(ctx, actor);
    expect(bundle.version).toBe(config.CONFIG_BUNDLE_VERSION);
    await config.updateConfig(ctx, actor, 'moderation', { reasonPresets: [], warnExpiryDays: null });
    const dry = await config.importConfig(ctx, actor, bundle, { dryRun: true });
    expect(dry.changed).toEqual(['moderation']);
    expect((await config.loadModuleConfig(ctx, 'moderation')).warnExpiryDays).toBeNull(); // dry-run : rien écrit
    const res = await config.importConfig(ctx, actor, bundle);
    expect(res.changed).toEqual(['moderation']);
    expect(await config.loadModuleConfig(ctx, 'moderation')).toMatchObject({ reasonPresets: ['Spam'], warnExpiryDays: 30 });
    expect((await config.importConfig(ctx, actor, bundle)).changed).toEqual([]);
    expect(await db.prisma.auditLog.count({ where: { action: { in: ['config.export', 'config.import'] } } })).toBe(3);
  });
  it('import : une sauvegarde invalide ou non autorisée ne modifie rien', async () => {
    const { ctx } = makeCtx();
    await config.updateConfig(ctx, actor, 'moderation', { warnExpiryDays: 10 });
    const bad = { version: 1, exportedAt: 'x', modules: { moderation: { warnExpiryDays: 20 }, logging: { enabled: 'oui' } } };
    await expect(config.importConfig(ctx, actor, bad)).rejects.toBeInstanceOf(ValidationError);
    expect((await config.loadModuleConfig(ctx, 'moderation')).warnExpiryDays).toBe(10);
    await expect(config.importConfig(ctx, actor, { version: 2, modules: {} })).rejects.toBeInstanceOf(ValidationError);
    await expect(config.importConfig(ctx, actor, { version: 1, modules: { inconnu: {} } })).rejects.toBeInstanceOf(ValidationError);
    const limited = makeCtx(['config.read', 'config.write']).ctx;
    const withBot = { version: 1, exportedAt: 'x', modules: { moderation: { warnExpiryDays: 20 }, bot: { enablePresence: false } } };
    await expect(config.importConfig(limited, actor, withBot)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await config.loadModuleConfig(ctx, 'moderation')).warnExpiryDays).toBe(10);
  });
});
