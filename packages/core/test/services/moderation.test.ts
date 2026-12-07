import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { DiscordFailureError, ForbiddenError, HierarchyError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as mod from '../../src/services/moderation';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(async () => {
  await db.reset();
  mod.resetDmLimiter();
});

const DAY = 86_400_000;
const clock = { now: new Date('2026-03-01T12:00:00Z') };
const actor: Actor = { source: 'dashboard', discordUserId: 'mod' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [
      { id: 'r-bot', name: 'Bot', position: 50 },
      { id: 'r-high', name: 'Haut', position: 30 },
      { id: 'r-mod', name: 'Mod', position: 20 },
      { id: 'r-low', name: 'Bas', position: 5 },
      { id: 'r-member', name: 'Membre', position: 1 },
      { id: 'r-admin', name: 'Admin', position: 4, permissions: ['Administrator'] },
      { id: 'r-above', name: 'Au-dessus', position: 25 },
    ],
    members: [
      { id: 'owner' },
      { id: 'bot', roleIds: ['r-bot'], isBot: true },
      { id: 'mod', roleIds: ['r-mod'] },
      { id: 'peer', roleIds: ['r-mod'] },
      { id: 'high', roleIds: ['r-high'] },
      { id: 'user', roleIds: ['r-member'] },
    ],
    channels: [{ id: 'chan', name: 'general', type: 'text' }],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: gw,
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date(clock.now),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}

async function sanctionCount(where: object = {}) {
  return db.prisma.sanction.count({ where });
}

type Call = (ctx: ServiceContext, target: string) => Promise<unknown>;
const memberActions: [string, PermissionKey, Call][] = [
  ['warn', 'member.warn', (c, t) => mod.warn(c, actor, { targetId: t, reason: 'x' })],
  ['timeout', 'member.timeout', (c, t) => mod.timeout(c, actor, { targetId: t, durationMs: 60_000 })],
  ['kick', 'member.kick', (c, t) => mod.kick(c, actor, { targetId: t, reason: 'x' })],
  ['ban', 'member.ban', (c, t) => mod.ban(c, actor, { targetId: t, reason: 'x' })],
  ['softban', 'member.ban', (c, t) => mod.softban(c, actor, { targetId: t, reason: 'x' })],
  ['setNickname', 'member.nickname', (c, t) => mod.setNickname(c, actor, { targetId: t, nickname: 'n' })],
  ['addRole', 'member.role', (c, t) => mod.addRole(c, actor, { targetId: t, roleId: 'r-low' })],
  ['disconnectVoice', 'member.timeout', (c, t) => mod.disconnectVoice(c, actor, { targetId: t })],
];

describe.each(memberActions)('%s — garde-fous', (_name, permission, call) => {
  it('refuse sans permission, sans toucher à Discord ni à la base', async () => {
    const { ctx, gw } = makeCtx(ALL_PERMISSIONS.filter((k) => k !== permission));
    await expect(call(ctx, 'user')).rejects.toBeInstanceOf(ForbiddenError);
    expect(gw.calls.filter((c) => !['getMember', 'getGuild'].includes(c.method))).toEqual([]);
    expect(await sanctionCount()).toBe(0);
  });

  it('refuse une cible de rang égal', async () => {
    const { ctx, gw } = makeCtx();
    await expect(call(ctx, 'peer')).rejects.toBeInstanceOf(HierarchyError);
    expect(gw.calls.some((c) => ['banMember', 'kickMember', 'timeoutMember', 'setNickname', 'addRole', 'sendDm', 'disconnectVoice'].includes(c.method))).toBe(false);
    expect(await sanctionCount()).toBe(0);
  });

  it('refuse une cible de rang supérieur', async () => {
    const { ctx } = makeCtx();
    await expect(call(ctx, 'high')).rejects.toBeInstanceOf(HierarchyError);
  });

  it('refuse le propriétaire et le bot', async () => {
    const { ctx } = makeCtx();
    await expect(call(ctx, 'owner')).rejects.toBeInstanceOf(HierarchyError);
    await expect(call(ctx, 'bot')).rejects.toBeInstanceOf(HierarchyError);
  });
});

describe('échec de Discord', () => {
  it.each([
    ['timeout', 'timeoutMember', (c: ServiceContext) => mod.timeout(c, actor, { targetId: 'user', durationMs: 60_000 })],
    ['kick', 'kickMember', (c: ServiceContext) => mod.kick(c, actor, { targetId: 'user', reason: 'x' })],
    ['ban', 'banMember', (c: ServiceContext) => mod.ban(c, actor, { targetId: 'user', reason: 'x' })],
    ['addRole', 'addRole', (c: ServiceContext) => mod.addRole(c, actor, { targetId: 'user', roleId: 'r-low' })],
  ] as const)('%s : aucune sanction enregistrée, erreur claire', async (_n, method, run) => {
    const { ctx, gw } = makeCtx();
    gw.failNext(method);
    await expect(run(ctx)).rejects.toBeInstanceOf(DiscordFailureError);
    expect(await sanctionCount()).toBe(0);
  });

  it('une action réussie est tracée dans l’audit', async () => {
    const { ctx } = makeCtx();
    await mod.kick(ctx, actor, { targetId: 'user', reason: 'spam' });
    const log = await db.prisma.auditLog.findFirstOrThrow({ where: { action: 'moderation.kick' } });
    expect(log.targetId).toBe('user');
  });
});

describe('messages privés', () => {
  it('DM fermés : l’avertissement est enregistré et signalé', async () => {
    const { ctx, gw } = makeCtx();
    gw.closedDms.add('user');
    const res = await mod.warn(ctx, actor, { targetId: 'user', reason: 'insulte' });
    expect(res.dmDelivered).toBe(false);
    expect(res.sanction?.type).toBe('WARN');
    expect(await sanctionCount({ type: 'WARN' })).toBe(1);
  });

  it('le DM de sanction contient le motif', async () => {
    const { ctx, gw } = makeCtx();
    const res = await mod.warn(ctx, actor, { targetId: 'user', reason: 'insulte' });
    expect(res.dmDelivered).toBe(true);
    expect(JSON.stringify(gw.dms[0]?.payload)).toContain('insulte');
  });

  it('un DM individuel est limité par modérateur', async () => {
    const { ctx } = makeCtx();
    await ctx.prisma.guildConfig.create({ data: { guildId: 'g1', config: { moderation: { dmPerHourPerModerator: 2 } } } });
    await mod.sendDirectMessage(ctx, actor, { targetId: 'user', content: 'un' });
    await mod.sendDirectMessage(ctx, actor, { targetId: 'user', content: 'deux' });
    await expect(mod.sendDirectMessage(ctx, actor, { targetId: 'user', content: 'trois' })).rejects.toBeInstanceOf(ForbiddenError);
    clock.now = new Date(clock.now.getTime() + 61 * 60_000);
    await expect(mod.sendDirectMessage(ctx, actor, { targetId: 'user', content: 'quatre' })).resolves.toMatchObject({ dmDelivered: true });
    clock.now = new Date('2026-03-01T12:00:00Z');
  });

  it('au-delà de la limite, la notification de sanction est omise mais la sanction appliquée', async () => {
    const { ctx } = makeCtx();
    await ctx.prisma.guildConfig.create({ data: { guildId: 'g1', config: { moderation: { dmPerHourPerModerator: 1 } } } });
    await mod.sendDirectMessage(ctx, actor, { targetId: 'user', content: 'un' });
    const res = await mod.warn(ctx, actor, { targetId: 'user', reason: 'x' });
    expect(res.dmDelivered).toBe(false);
    expect(res.sanction).toBeDefined();
  });

  it('refuse un DM vide ou trop long', async () => {
    const { ctx } = makeCtx();
    await expect(mod.sendDirectMessage(ctx, actor, { targetId: 'user', content: '  ' })).rejects.toBeInstanceOf(ValidationError);
    await expect(mod.sendDirectMessage(ctx, actor, { targetId: 'user', content: 'x'.repeat(2001) })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('validations', () => {
  it.each([29 * DAY, 28 * DAY + 1, 0, -60_000, Number.NaN])('timeout de %s ms refusé', async (ms) => {
    const { ctx, gw } = makeCtx();
    await expect(mod.timeout(ctx, actor, { targetId: 'user', durationMs: ms })).rejects.toBeInstanceOf(ValidationError);
    expect(gw.callsTo('timeoutMember')).toHaveLength(0);
  });

  it('timeout de 28 jours accepté', async () => {
    const { ctx } = makeCtx();
    await expect(mod.timeout(ctx, actor, { targetId: 'user', durationMs: 28 * DAY })).resolves.toBeDefined();
  });

  it.each([
    ['ban', (c: ServiceContext) => mod.ban(c, actor, { targetId: 'user', reason: '' })],
    ['kick', (c: ServiceContext) => mod.kick(c, actor, { targetId: 'user', reason: '  ' })],
    ['softban', (c: ServiceContext) => mod.softban(c, actor, { targetId: 'user', reason: '' })],
    ['warn', (c: ServiceContext) => mod.warn(c, actor, { targetId: 'user', reason: '' })],
  ])('%s sans motif refusé', async (_n, run) => {
    const { ctx } = makeCtx();
    await expect(run(ctx)).rejects.toBeInstanceOf(ValidationError);
  });

  it.each([0, 101, -3, 2.5])('purge de %s messages refusée', async (count) => {
    const { ctx } = makeCtx();
    await expect(mod.purge(ctx, actor, { channelId: 'chan', count })).rejects.toBeInstanceOf(ValidationError);
  });

  it('slowmode hors limites refusé', async () => {
    const { ctx } = makeCtx();
    await expect(mod.setSlowmode(ctx, actor, { channelId: 'chan', seconds: 21601 })).rejects.toBeInstanceOf(ValidationError);
    await expect(mod.setSlowmode(ctx, actor, { channelId: 'chan', seconds: -1 })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('effets', () => {
  it('softban = ban puis unban, sanction SOFTBAN', async () => {
    const { ctx, gw } = makeCtx();
    const res = await mod.softban(ctx, actor, { targetId: 'user', reason: 'spam' });
    expect(gw.callsTo('banMember')).toHaveLength(1);
    expect(gw.callsTo('unbanMember')).toHaveLength(1);
    expect(gw.bans.has('user')).toBe(false);
    expect(res.sanction?.type).toBe('SOFTBAN');
  });

  it('softban dont le déban échoue laisse un ban actif enregistré', async () => {
    const { ctx, gw } = makeCtx();
    gw.failNext('unbanMember');
    await expect(mod.softban(ctx, actor, { targetId: 'user', reason: 'spam' })).rejects.toBeInstanceOf(DiscordFailureError);
    expect(gw.bans.has('user')).toBe(true);
    expect(await sanctionCount({ type: 'BAN', status: 'ACTIVE' })).toBe(1);
  });

  it('un ban temporaire planifie la levée', async () => {
    const { ctx } = makeCtx();
    const res = await mod.ban(ctx, actor, { targetId: 'user', reason: 'x', durationMs: 2 * DAY });
    expect(res.sanction?.expiresAt?.getTime()).toBe(clock.now.getTime() + 2 * DAY);
    expect(await db.prisma.scheduledJob.count({ where: { type: 'sanction.expire' } })).toBe(1);
  });

  it('on peut bannir par identifiant un utilisateur absent du serveur', async () => {
    const { ctx, gw } = makeCtx();
    await mod.ban(ctx, actor, { targetId: 'absent', reason: 'x' });
    expect(gw.bans.has('absent')).toBe(true);
  });

  it('unban d’un utilisateur non banni refusé', async () => {
    const { ctx } = makeCtx();
    await expect(mod.unban(ctx, actor, { targetId: 'user' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('unban lève le ban et clôt la sanction active', async () => {
    const { ctx, gw } = makeCtx();
    await mod.ban(ctx, actor, { targetId: 'user', reason: 'x' });
    await mod.unban(ctx, actor, { targetId: 'user', reason: 'pardon' });
    expect(gw.bans.has('user')).toBe(false);
    expect(await sanctionCount({ type: 'BAN', status: 'REVERTED' })).toBe(1);
    expect(await sanctionCount({ type: 'UNBAN' })).toBe(1);
  });

  it('untimeout retire le timeout et clôt la sanction', async () => {
    const { ctx, gw } = makeCtx();
    await mod.timeout(ctx, actor, { targetId: 'user', durationMs: 600_000 });
    await mod.untimeout(ctx, actor, { targetId: 'user' });
    expect((await gw.getMember('user'))?.timeoutUntil).toBeNull();
    expect(await sanctionCount({ type: 'TIMEOUT', status: 'REVERTED' })).toBe(1);
  });

  it('purge supprime et enregistre', async () => {
    const { ctx } = makeCtx();
    const res = await mod.purge(ctx, actor, { channelId: 'chan', count: 10 });
    expect(res.deleted).toBe(10);
    expect(await sanctionCount({ type: 'PURGE' })).toBe(1);
  });

  it('lock / unlock / slowmode agissent sur le salon', async () => {
    const { ctx, gw } = makeCtx();
    await mod.lockChannel(ctx, actor, { channelId: 'chan' });
    expect(gw.locked.has('chan')).toBe(true);
    await mod.unlockChannel(ctx, actor, { channelId: 'chan' });
    expect(gw.locked.has('chan')).toBe(false);
    await mod.setSlowmode(ctx, actor, { channelId: 'chan', seconds: 30 });
    expect(gw.slowmodes.get('chan')).toBe(30);
  });

  it('les seuils d’avertissements déclenchent une sanction automatique (source automod)', async () => {
    const { ctx, gw } = makeCtx();
    await ctx.prisma.guildConfig.create({
      data: { guildId: 'g1', config: { moderation: { warnThresholds: [{ count: 2, action: 'TIMEOUT', durationMs: 600_000 }] } } },
    });
    const first = await mod.warn(ctx, actor, { targetId: 'user', reason: 'un' });
    expect(first.autoSanction).toBeUndefined();
    const second = await mod.warn(ctx, actor, { targetId: 'user', reason: 'deux' });
    expect(second.autoSanction?.type).toBe('TIMEOUT');
    expect(second.autoSanction?.source).toBe('automod');
    expect((await gw.getMember('user'))?.timeoutUntil).toBeInstanceOf(Date);
  });
});

describe('rôles', () => {
  it('refuse d’attribuer un rôle au-dessus de l’acteur', async () => {
    const { ctx } = makeCtx();
    await expect(mod.addRole(ctx, actor, { targetId: 'user', roleId: 'r-above' })).rejects.toBeInstanceOf(HierarchyError);
  });

  it('refuse un rôle dangereux sans role.manage', async () => {
    const { ctx } = makeCtx(ALL_PERMISSIONS.filter((k) => k !== 'role.manage'));
    await expect(mod.addRole(ctx, actor, { targetId: 'user', roleId: 'r-admin' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('un rôle temporaire est enregistré et planifié', async () => {
    const { ctx, gw } = makeCtx();
    const res = await mod.addRole(ctx, actor, { targetId: 'user', roleId: 'r-low', durationMs: DAY });
    expect((await gw.getMember('user'))?.roleIds).toContain('r-low');
    expect(res.sanction?.status).toBe('ACTIVE');
    expect(await db.prisma.scheduledJob.count({ where: { type: 'sanction.expire' } })).toBe(1);
  });

  it('retire un rôle', async () => {
    const { ctx, gw } = makeCtx();
    await mod.addRole(ctx, actor, { targetId: 'user', roleId: 'r-low' });
    await mod.removeRole(ctx, actor, { targetId: 'user', roleId: 'r-low' });
    expect((await gw.getMember('user'))?.roleIds).not.toContain('r-low');
  });
});
