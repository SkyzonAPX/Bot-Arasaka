import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import { updateConfig } from '../../src/services/config';
import { purgeExpired } from '../../src/services/retention';
import * as logging from '../../src/services/logging';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());
const actor: Actor = { source: 'dashboard', discordUserId: 'admin' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'o',
    botId: 'b',
    channels: [{ id: '11111', name: 'logs', type: 'text' }, { id: '22222', name: 'secret', type: 'text' }],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: gw,
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date('2026-03-01T12:00:00Z'),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}
const msg = (over: object = {}) => ({ messageId: 'm1', channelId: '33333', authorId: 'u1', content: 'bonjour', ...over });

describe('journal des messages', () => {
  it('module messages désactivé → aucun MessageLog', async () => {
    const { ctx } = makeCtx();
    await logging.recordMessageCreate(ctx, msg());
    expect(await db.prisma.messageLog.count()).toBe(0);
  });

  it('activé : conserve, historise les modifications et la suppression', async () => {
    const { ctx } = makeCtx();
    await updateConfig(ctx, actor, 'logging', { logMessages: true });
    await logging.recordMessageCreate(ctx, msg());
    await logging.recordMessageEdit(ctx, msg({ content: 'salut' }));
    await logging.recordMessageDelete(ctx, { messageId: 'm1', channelId: '33333' });
    const row = await db.prisma.messageLog.findFirstOrThrow();
    expect(row.content).toBe('salut');
    expect(row.deletedAt).not.toBeNull();
    expect(await db.prisma.logEntry.count({ where: { category: 'message_delete' } })).toBe(1);
  });

  it('salon exempté ignoré ; messages de bots ignorés', async () => {
    const { ctx } = makeCtx();
    await updateConfig(ctx, actor, 'logging', { logMessages: true, ignoredChannelIds: ['22222'] });
    await logging.recordMessageCreate(ctx, msg({ channelId: '22222' }));
    await logging.recordMessageCreate(ctx, msg({ messageId: 'm2', isBot: true }));
    expect(await db.prisma.messageLog.count()).toBe(0);
  });
});

describe('recordLog', () => {
  it('catégorie sans salon configuré → base seulement', async () => {
    const { ctx, gw } = makeCtx();
    await logging.recordLog(ctx, { category: 'ban', summary: 'x' });
    expect(await db.prisma.logEntry.count()).toBe(1);
    expect(gw.callsTo('sendMessage')).toHaveLength(0);
  });

  it('avec salon configuré → publié ; échec d’envoi non bloquant', async () => {
    const { ctx, gw } = makeCtx();
    await updateConfig(ctx, actor, 'logging', { channels: { ban: '11111' } });
    await logging.recordLog(ctx, { category: 'ban', summary: 'x' });
    expect(gw.callsTo('sendMessage')).toHaveLength(1);
    gw.failNext('sendMessage');
    await logging.recordLog(ctx, { category: 'ban', summary: 'y' });
    expect(await db.prisma.logEntry.count()).toBe(2);
  });

  it('module de journalisation désactivé → rien', async () => {
    const { ctx } = makeCtx();
    await updateConfig(ctx, actor, 'logging', { enabled: false });
    await logging.recordLog(ctx, { category: 'ban', summary: 'x' });
    expect(await db.prisma.logEntry.count()).toBe(0);
  });

  it('les sanctions émises sur le bus sont journalisées', async () => {
    const { ctx } = makeCtx();
    logging.registerLogSubscribers(ctx);
    await ctx.bus.emit({ type: 'sanction.created', guildId: 'g1', at: new Date(), data: { sanctionId: 's', caseNumber: 4, type: 'BAN', targetId: 'u', moderatorId: 'm' } });
    await new Promise((r) => setTimeout(r, 200));
    expect(await db.prisma.logEntry.count({ where: { category: 'ban' } })).toBe(1);
  });
});

describe('export', () => {
  it('refusé sans log.export', async () => {
    const { ctx } = makeCtx(['log.read']);
    await expect(logging.exportLogs(ctx, actor, {}, 'csv')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('préfixe les cellules CSV commençant par = + - @', async () => {
    const { ctx } = makeCtx();
    for (const s of ['=1+1', '+cmd', '-2', '@SUM(A1)']) await logging.recordLog(ctx, { category: 'automatic', summary: s });
    const out = await logging.exportLogs(ctx, actor, {}, 'csv');
    for (const s of ['=1+1', '+cmd', '-2', '@SUM(A1)']) {
      expect(out.body).toContain(`'${s}`);
      expect(out.body).not.toMatch(new RegExp(`(^|,)${s.replace(/[+()@=]/g, '\\$&')}`, 'm'));
    }
    expect(logging.csvCell('a,"b"')).toBe('"a,""b"""');
  });

  it('le contenu des messages est absent pour qui n’a pas log.read', async () => {
    const { ctx } = makeCtx();
    await logging.recordLog(ctx, { category: 'message_delete', summary: 'supprimé', data: { content: 'SECRET' } });
    const full = await logging.exportLogs(ctx, actor, {}, 'json');
    expect(full.body).toContain('SECRET');
    const limited = makeCtx(['log.export']).ctx;
    const out = await logging.exportLogs(limited, actor, {}, 'json');
    expect(out.body).not.toContain('SECRET');
    expect((await db.prisma.auditLog.count({ where: { action: 'logs.export' } }))).toBe(2);
  });

  it('refuse une catégorie inconnue', async () => {
    const { ctx } = makeCtx();
    await expect(logging.searchLogs(ctx, actor, { category: 'nope' as 'ban' }, { page: 0, pageSize: 10 })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('rétention', () => {
  it('supprime les entrées plus anciennes que la durée configurée', async () => {
    const { ctx } = makeCtx();
    await db.prisma.logEntry.create({ data: { guildId: 'g1', category: 'ban', summary: 'vieux', createdAt: new Date('2025-01-01') } });
    await logging.recordLog(ctx, { category: 'ban', summary: 'récent' });
    expect((await purgeExpired(ctx)).logs).toBe(1);
    expect(await db.prisma.logEntry.count()).toBe(1);
  });
});
