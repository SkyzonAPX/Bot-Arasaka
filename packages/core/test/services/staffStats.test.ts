import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { STAFF_DISCLAIMER, compareStaff, periodRange, staffActivity } from '../../src/services/staffStats';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'lead' };
const NOW = new Date('2026-06-17T12:00:00Z'); // mercredi
const makeCtx = (grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => NOW, grantsFor: () => Promise.resolve(new Set(grants)),
});
const log = (actorId: string, action: string, createdAt = NOW, extra: Record<string, unknown> = {}) =>
  db.prisma.auditLog.create({ data: { guildId: 'g1', actorId, source: 'dashboard', action, createdAt, ...extra } });
const range = { from: new Date('2026-06-01T00:00:00Z'), to: NOW };

describe('staffActivity', () => {
  it('compte par type et ignore les entrées techniques, refusées ou automatiques', async () => {
    await log('m1', 'moderation.warn'); await log('m1', 'moderation.warn'); await log('m1', 'moderation.ban');
    await log('m1', 'moderation.role.add'); await log('m1', 'member.note.add'); await log('m1', 'ticket.close');
    await log('m1', 'permission.denied'); await log('m1', 'sensitive.read'); await log('m1', 'sanction.create');
    await log('m1', 'moderation.kick', NOW, { outcome: 'denied' });
    await log('automod', 'moderation.timeout', NOW, { source: 'automod' });
    const { rows } = await staffActivity(makeCtx(), actor, range);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: 'm1', warns: 2, bans: 1, roleChanges: 1, notes: 1, adminActions: 1, kicks: 0, total: 6 });
  });
  it('respecte la période et regroupe par jour ou semaine', async () => {
    await log('m1', 'moderation.warn', new Date('2026-06-02T10:00:00Z'));
    await log('m1', 'moderation.warn', new Date('2026-06-03T10:00:00Z'));
    await log('m1', 'moderation.warn', new Date('2026-05-20T10:00:00Z'));
    const day = (await staffActivity(makeCtx(), actor, range)).rows[0];
    expect(day?.total).toBe(2);
    expect(day?.byBucket).toEqual([{ bucket: '2026-06-02', count: 1 }, { bucket: '2026-06-03', count: 1 }]);
    const week = (await staffActivity(makeCtx(), actor, { ...range, bucket: 'week' })).rows[0];
    expect(week?.byBucket).toEqual([{ bucket: '2026-06-01', count: 2 }]);
  });
  it('compareStaff renvoie une ligne par modérateur, zéros compris, avec l’avertissement', async () => {
    await log('m1', 'moderation.warn');
    const res = await compareStaff(makeCtx(), actor, ['m1', 'm2'], range);
    expect(res.rows.map((r) => [r.actorId, r.total])).toEqual([['m1', 1], ['m2', 0]]);
    expect(res.disclaimer).toBe(STAFF_DISCLAIMER);
  });
  it('exige staff.stats', async () => {
    await expect(staffActivity(makeCtx(DEFAULT_ROLES.MODERATOR), actor, range)).rejects.toThrow(ForbiddenError);
  });
  it('periodRange : jour, semaine (lundi) et mois', () => {
    expect(periodRange('today', NOW).from.toISOString()).toBe('2026-06-17T00:00:00.000Z');
    expect(periodRange('week', NOW).from.toISOString()).toBe('2026-06-15T00:00:00.000Z');
    expect(periodRange('month', NOW).from.toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });
});
