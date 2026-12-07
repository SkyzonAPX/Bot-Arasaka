import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { resolveGrants, type PermissionKey } from '../../src/permissions';
import {
  createSanction,
  expireSanction,
  findTriggeredThreshold,
  listSanctions,
  recordSanction,
  revertSanction,
} from '../../src/services/sanctions';
import { openCase, attachToCase, listCases } from '../../src/services/cases';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const clock = { now: new Date('2026-03-01T12:00:00Z') };
const DAY = 86_400_000;

function makeCtx(grants: readonly PermissionKey[] = [...resolveGrants('MOD_LEAD')]) {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [{ id: 'r-bot', name: 'Bot', position: 50 }, { id: 'r1', name: 'Muet', position: 1 }],
    members: [{ id: 'bot', roleIds: ['r-bot'], isBot: true }, { id: 'u1' }, { id: 'u2' }, { id: 'mod' }],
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

const mod: Actor = { source: 'dashboard', discordUserId: 'mod' };

async function configure(ctx: ServiceContext, moderation: object) {
  await ctx.prisma.guildConfig.upsert({
    where: { guildId: 'g1' },
    create: { guildId: 'g1', config: { moderation } },
    update: { config: { moderation } },
  });
}

describe('recordSanction', () => {
  it('numérote, journalise l’événement et émet un événement temps réel', async () => {
    const { ctx } = makeCtx();
    const emitted: string[] = [];
    ctx.bus.on('sanction.created', (e) => void emitted.push(`${e.data.caseNumber}`));
    const a = await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard', reason: 'spam' });
    const b = await recordSanction(ctx, { targetId: 'u1', type: 'KICK', moderatorId: 'mod', source: 'discord', reason: 'x' });
    expect([a.caseNumber, b.caseNumber]).toEqual([1, 2]);
    expect(a.status).toBe('ACTIVE');
    expect(b.status).toBe('DONE');
    expect(await db.prisma.sanctionEvent.count({ where: { sanctionId: a.id, action: 'created' } })).toBe(1);
    expect(emitted).toEqual(['1', '2']);
  });

  it('un avertissement expire selon la configuration', async () => {
    const { ctx } = makeCtx();
    await configure(ctx, { warnExpiryDays: 30 });
    const w = await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    expect(w.expiresAt?.getTime()).toBe(clock.now.getTime() + 30 * DAY);
    expect(await db.prisma.scheduledJob.count({ where: { type: 'sanction.expire' } })).toBe(1);
  });

  it('un ban temporaire planifie son expiration', async () => {
    const { ctx } = makeCtx();
    const s = await recordSanction(ctx, { targetId: 'u1', type: 'BAN', moderatorId: 'mod', source: 'dashboard', durationMs: 2 * DAY });
    expect(s.expiresAt?.getTime()).toBe(clock.now.getTime() + 2 * DAY);
  });
});

describe('createSanction (manuel)', () => {
  it('refuse un Lecteur', async () => {
    const { ctx } = makeCtx(['sanction.view', 'member.view']);
    await expect(createSanction(ctx, mod, { targetId: 'u1', type: 'WARN', reason: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.prisma.sanction.count()).toBe(0);
  });

  it('exige la permission correspondant au type (ban ≠ warn)', async () => {
    const { ctx } = makeCtx(['member.warn']);
    await expect(createSanction(ctx, mod, { targetId: 'u1', type: 'BAN', reason: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createSanction(ctx, mod, { targetId: 'u1', type: 'WARN', reason: 'x' })).resolves.toMatchObject({ type: 'WARN' });
  });
});

describe('revertSanction', () => {
  it('refuse d’annuler un kick', async () => {
    const { ctx } = makeCtx();
    const kick = await recordSanction(ctx, { targetId: 'u1', type: 'KICK', moderatorId: 'mod', source: 'dashboard' });
    await expect(revertSanction(ctx, mod, kick.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it('annule un avertissement et garde l’historique', async () => {
    const { ctx } = makeCtx();
    const w = await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    const reverted = await revertSanction(ctx, mod, w.id, 'erreur');
    expect(reverted.status).toBe('REVERTED');
    expect(reverted.revertedBy).toBe('mod');
    expect(await db.prisma.sanctionEvent.count({ where: { sanctionId: w.id } })).toBe(2);
  });

  it('un ban annulé débannit réellement sur Discord', async () => {
    const { ctx, gw } = makeCtx();
    await gw.banMember('u1', {});
    const ban = await recordSanction(ctx, { targetId: 'u1', type: 'BAN', moderatorId: 'mod', source: 'dashboard' });
    await revertSanction(ctx, mod, ban.id);
    expect(gw.bans.has('u1')).toBe(false);
  });

  it('si Discord échoue, la sanction reste active', async () => {
    const { ctx, gw } = makeCtx();
    await gw.banMember('u1', {});
    const ban = await recordSanction(ctx, { targetId: 'u1', type: 'BAN', moderatorId: 'mod', source: 'dashboard' });
    gw.failNext('unbanMember');
    await expect(revertSanction(ctx, mod, ban.id)).rejects.toThrow();
    expect((await db.prisma.sanction.findUniqueOrThrow({ where: { id: ban.id } })).status).toBe('ACTIVE');
  });

  it('refuse une double annulation', async () => {
    const { ctx } = makeCtx();
    const w = await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    await revertSanction(ctx, mod, w.id);
    await expect(revertSanction(ctx, mod, w.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it('exige sanction.revert', async () => {
    const { ctx } = makeCtx(['sanction.view']);
    const w = await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    await expect(revertSanction(ctx, mod, w.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('expiration', () => {
  it('un avertissement expiré passe en EXPIRED et ne compte plus pour les seuils', async () => {
    const { ctx } = makeCtx();
    await configure(ctx, { warnExpiryDays: 1, warnThresholds: [{ count: 2, action: 'TIMEOUT', durationMs: 600000 }] });
    const w1 = await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    clock.now = new Date(clock.now.getTime() + 2 * DAY);
    await expireSanction(ctx, w1.id);
    expect((await db.prisma.sanction.findUniqueOrThrow({ where: { id: w1.id } })).status).toBe('EXPIRED');
    await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    expect(await findTriggeredThreshold(ctx, 'u1')).toBeNull();
    clock.now = new Date('2026-03-01T12:00:00Z');
  });

  it('un ban temporaire expiré débannit', async () => {
    const { ctx, gw } = makeCtx();
    await gw.banMember('u1', {});
    const ban = await recordSanction(ctx, { targetId: 'u1', type: 'BAN', moderatorId: 'mod', source: 'dashboard', durationMs: DAY });
    await expireSanction(ctx, ban.id);
    expect(gw.bans.has('u1')).toBe(true); // pas encore échu
    clock.now = new Date(clock.now.getTime() + 2 * DAY);
    await expireSanction(ctx, ban.id);
    clock.now = new Date('2026-03-01T12:00:00Z');
    expect(gw.bans.has('u1')).toBe(false);
    expect((await db.prisma.sanction.findUniqueOrThrow({ where: { id: ban.id } })).status).toBe('EXPIRED');
  });

  it('ne fait rien pour une sanction déjà annulée', async () => {
    const { ctx } = makeCtx();
    const w = await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    await revertSanction(ctx, mod, w.id);
    await expireSanction(ctx, w.id);
    expect((await db.prisma.sanction.findUniqueOrThrow({ where: { id: w.id } })).status).toBe('REVERTED');
  });
});

describe('seuils d’avertissements', () => {
  it('déclenche exactement au seuil configuré', async () => {
    const { ctx } = makeCtx();
    await configure(ctx, { warnThresholds: [{ count: 3, action: 'TIMEOUT', durationMs: 600000 }] });
    for (let i = 0; i < 2; i++) await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    expect(await findTriggeredThreshold(ctx, 'u1')).toBeNull();
    await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    expect(await findTriggeredThreshold(ctx, 'u1')).toEqual({ count: 3, action: 'TIMEOUT', durationMs: 600000 });
    await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    expect(await findTriggeredThreshold(ctx, 'u1')).toBeNull();
  });

  it('ne compte que les avertissements du membre concerné', async () => {
    const { ctx } = makeCtx();
    await configure(ctx, { warnThresholds: [{ count: 2, action: 'KICK' }] });
    await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    await recordSanction(ctx, { targetId: 'u2', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    expect(await findTriggeredThreshold(ctx, 'u2')).toBeNull();
  });
});

describe('listSanctions', () => {
  it('combine les filtres et pagine', async () => {
    const { ctx } = makeCtx();
    await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard', reason: 'insulte' });
    await recordSanction(ctx, { targetId: 'u1', type: 'BAN', moderatorId: 'mod', source: 'dashboard', reason: 'récidive' });
    await recordSanction(ctx, { targetId: 'u2', type: 'WARN', moderatorId: 'other', source: 'discord', reason: 'spam' });
    const byType = await listSanctions(ctx, mod, { type: 'WARN' }, { page: 0, pageSize: 10 });
    expect(byType.total).toBe(2);
    const byTarget = await listSanctions(ctx, mod, { targetId: 'u1', type: 'WARN' }, { page: 0, pageSize: 10 });
    expect(byTarget.items.map((s) => s.reason)).toEqual(['insulte']);
    const byReason = await listSanctions(ctx, mod, { reason: 'RÉCID' }, { page: 0, pageSize: 10 });
    expect(byReason.total).toBe(1);
    const byMod = await listSanctions(ctx, mod, { moderatorId: 'other' }, { page: 0, pageSize: 10 });
    expect(byMod.total).toBe(1);
    const paged = await listSanctions(ctx, mod, {}, { page: 1, pageSize: 2 });
    expect(paged.items).toHaveLength(1);
    expect(paged.total).toBe(3);
  });

  it('filtre par plage de dates', async () => {
    const { ctx } = makeCtx();
    await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    const res = await listSanctions(ctx, mod, { from: new Date('2026-04-01T00:00:00Z') }, { page: 0, pageSize: 10 });
    expect(res.total).toBe(0);
  });

  it('retrouve par nom de membre', async () => {
    const { ctx } = makeCtx();
    await db.prisma.memberProfile.create({ data: { guildId: 'g1', userId: 'u1', username: 'alice', roleIds: [] } });
    await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    await recordSanction(ctx, { targetId: 'u2', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    const res = await listSanctions(ctx, mod, { targetQuery: 'ALI' }, { page: 0, pageSize: 10 });
    expect(res.items.map((s) => s.targetId)).toEqual(['u1']);
  });

  it('exige sanction.view', async () => {
    const { ctx } = makeCtx([]);
    await expect(listSanctions(ctx, mod, {}, { page: 0, pageSize: 10 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('dossiers', () => {
  it('regroupe les sanctions d’un même membre', async () => {
    const { ctx } = makeCtx();
    const c = await openCase(ctx, mod, { targetId: 'u1', title: 'Harcèlement' });
    const w = await recordSanction(ctx, { targetId: 'u1', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    await attachToCase(ctx, mod, w.id, c.id);
    const cases = await listCases(ctx, mod, { targetId: 'u1' });
    expect(cases[0]?.sanctionCount).toBe(1);
  });

  it('refuse de rattacher la sanction d’un autre membre', async () => {
    const { ctx } = makeCtx();
    const c = await openCase(ctx, mod, { targetId: 'u1' });
    const w = await recordSanction(ctx, { targetId: 'u2', type: 'WARN', moderatorId: 'mod', source: 'dashboard' });
    await expect(attachToCase(ctx, mod, w.id, c.id)).rejects.toBeInstanceOf(ValidationError);
  });
});
