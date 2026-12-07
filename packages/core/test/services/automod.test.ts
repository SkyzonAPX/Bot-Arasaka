import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as automod from '../../src/services/automod';
import { updateConfig } from '../../src/services/config';
import { resetDmLimiter } from '../../src/services/moderation';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
const clock = { now: new Date('2026-03-01T12:00:00Z') };
beforeEach(async () => {
  await db.reset();
  automod.resetAutomodHistory();
  resetDmLimiter();
  clock.now = new Date('2026-03-01T12:00:00Z');
});

const admin: Actor = { source: 'dashboard', discordUserId: 'admin' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS, ownerIds: string[] = []) {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [
      { id: '10001', name: 'Bot', position: 50 },
      { id: '10002', name: 'Membre', position: 1 },
      { id: '10003', name: 'Haut', position: 60 },
    ],
    members: [
      { id: 'owner' },
      { id: 'bot', roleIds: ['10001'], isBot: true },
      { id: 'user', roleIds: ['10002'] },
      { id: 'user2', roleIds: ['10002'] },
      { id: 'big', roleIds: ['10003'] },
      { id: 'staff', roleIds: ['10002'] },
    ],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: gw,
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds,
    now: () => new Date(clock.now),
    grantsFor: (a) => Promise.resolve(a.source === 'automod' ? new Set(ALL_PERMISSIONS) : new Set(grants)),
  };
  return { ctx, gw };
}

let seq = 0;
const incoming = (over: object = {}) => ({ messageId: `m${++seq}`, channelId: '555555', authorId: 'user', content: 'bonjour', mentionCount: 0, authorRoleIds: ['10002'], ...over });
const rule = (over: object = {}) => ({
  name: 'Mentions', type: 'mentions', enabled: true, simulate: false, config: { maxMentions: 3 }, actions: [{ type: 'delete' }, { type: 'warn' }], ...over,
});

async function enable(ctx: ServiceContext) {
  await updateConfig(ctx, admin, 'automod', { enabled: true });
}

describe('règles', () => {
  it('permissions, validation et audit', async () => {
    const { ctx } = makeCtx(['automod.read']);
    await expect(automod.createRule(ctx, admin, rule())).rejects.toBeInstanceOf(ForbiddenError);
    const full = makeCtx().ctx;
    await expect(automod.createRule(full, admin, rule({ config: { maxMentions: -4 } }))).rejects.toBeInstanceOf(ValidationError);
    await expect(automod.createRule(full, admin, rule({ type: 'inconnu' }))).rejects.toBeInstanceOf(ValidationError);
    const created = await automod.createRule(full, admin, rule());
    expect(await db.prisma.auditLog.count({ where: { action: 'automod.rule.create' } })).toBe(1);
    expect((await automod.listRules(ctx, admin)).map((r) => r.id)).toEqual([created.id]);
  });

  it('une règle par défaut démarre en simulation et désactivée', async () => {
    const { ctx } = makeCtx();
    const r = await automod.createRule(ctx, admin, { name: 'x', type: 'length' });
    expect(r.simulate).toBe(true);
    expect(r.enabled).toBe(false);
  });

  it('regex catastrophique refusée à l’enregistrement', async () => {
    const { ctx } = makeCtx();
    await expect(
      automod.createRule(ctx, admin, { name: 'evil', type: 'blacklist', config: { words: [], regex: ['(a+)+$'] } }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await db.prisma.automodRule.count()).toBe(0);
  });
});

describe('évaluation', () => {
  it('module désactivé → aucune évaluation', async () => {
    const { ctx, gw } = makeCtx();
    await automod.createRule(ctx, admin, rule());
    const out = await automod.evaluateMessage(ctx, incoming({ mentionCount: 9 }));
    expect(out.hits).toEqual([]);
    expect(gw.callsTo('deleteMessage')).toHaveLength(0);
  });

  it('applique supprimer + avertir et enregistre la détection', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx);
    await automod.createRule(ctx, admin, rule());
    const out = await automod.evaluateMessage(ctx, incoming({ mentionCount: 9 }));
    expect(out.hits).toHaveLength(1);
    expect(gw.callsTo('deleteMessage')).toHaveLength(1);
    const warn = await db.prisma.sanction.findFirstOrThrow({ where: { type: 'WARN' } });
    expect(warn.source).toBe('automod');
    expect((await db.prisma.automodHit.findFirstOrThrow()).simulated).toBe(false);
  });

  it('simulation : aucune action Discord, détection marquée simulée', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx);
    await automod.createRule(ctx, admin, rule({ simulate: true }));
    await automod.evaluateMessage(ctx, incoming({ mentionCount: 9 }));
    expect(gw.callsTo('deleteMessage')).toHaveLength(0);
    expect(await db.prisma.sanction.count()).toBe(0);
    expect((await db.prisma.automodHit.findFirstOrThrow()).simulated).toBe(true);
  });

  it('membre, rôle ou salon exempté ignoré', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx);
    await automod.createRule(ctx, admin, rule({ exemptUserIds: ['12345'], exemptRoleIds: ['10002'], exemptChannelIds: ['777777'] }));
    expect((await automod.evaluateMessage(ctx, incoming({ mentionCount: 9 }))).hits).toHaveLength(0);
    expect((await automod.evaluateMessage(ctx, incoming({ mentionCount: 9, authorRoleIds: [], channelId: '777777' }))).hits).toHaveLength(0);
    expect((await automod.evaluateMessage(ctx, incoming({ mentionCount: 9, authorRoleIds: [], authorId: '12345' }))).hits).toHaveLength(0);
    expect(gw.callsTo('deleteMessage')).toHaveLength(0);
  });

  it('le staff et les rangs protégés ne sont jamais sanctionnés (le message est tout de même supprimé)', async () => {
    const { ctx, gw } = makeCtx(ALL_PERMISSIONS, ['staff']);
    await enable(ctx);
    await automod.createRule(ctx, admin, rule());
    const staff = await automod.evaluateMessage(ctx, incoming({ authorId: 'staff', mentionCount: 9 }));
    const big = await automod.evaluateMessage(ctx, incoming({ authorId: 'big', mentionCount: 9, authorRoleIds: ['10003'] }));
    expect(staff.hits[0]?.actions.join()).toContain('ignoré');
    expect(big.hits[0]?.actions.join()).toContain('ignoré');
    expect(await db.prisma.sanction.count()).toBe(0);
    expect(gw.callsTo('timeoutMember')).toHaveLength(0);
  });

  it('suppression d’un message déjà supprimé → pas d’erreur', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx);
    await automod.createRule(ctx, admin, rule({ actions: [{ type: 'delete' }] }));
    gw.deletedMessages.add('gone');
    const out = await automod.evaluateMessage(ctx, incoming({ messageId: 'gone', mentionCount: 9 }));
    expect(out.hits[0]?.actions).toEqual(['delete:déjà supprimé']);
  });

  it('un échec d’action n’empêche pas les suivantes', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx);
    await automod.createRule(ctx, admin, rule());
    gw.failNext('deleteMessage');
    const out = await automod.evaluateMessage(ctx, incoming({ mentionCount: 9 }));
    expect(out.hits[0]?.actions).toEqual(['delete:échec', 'warn']);
  });

  it('spam : détecté sur l’historique d’un même auteur', async () => {
    const { ctx } = makeCtx();
    await enable(ctx);
    await automod.createRule(ctx, admin, { name: 'spam', type: 'spam', enabled: true, simulate: false, config: { maxMessages: 3, windowSec: 10 }, actions: [{ type: 'delete' }] });
    const outs = [];
    for (let i = 0; i < 4; i++) outs.push(await automod.evaluateMessage(ctx, incoming()));
    expect(outs.map((o) => o.hits.length)).toEqual([0, 0, 0, 1]);
  });

  it('addToCase rattache la sanction à un dossier', async () => {
    const { ctx } = makeCtx();
    await enable(ctx);
    await automod.createRule(ctx, admin, rule({ actions: [{ type: 'warn' }, { type: 'addToCase' }] }));
    await automod.evaluateMessage(ctx, incoming({ mentionCount: 9 }));
    expect((await db.prisma.sanction.findFirstOrThrow()).caseId).not.toBeNull();
  });

  it('testRule ne crée rien', async () => {
    const { ctx } = makeCtx();
    const r = await automod.createRule(ctx, admin, rule());
    expect((await automod.testRule(ctx, admin, r.id, '<@111111> <@222222> <@333333> <@444444>')).hit).not.toBeNull();
    expect(await db.prisma.automodHit.count()).toBe(0);
  });
});
