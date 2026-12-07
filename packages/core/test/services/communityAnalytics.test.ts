import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { changePct, communityAnalytics } from '../../src/services/communityAnalytics';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'lead' };
const NOW = new Date('2026-06-17T12:00:00Z');
const makeCtx = (grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.ADMIN): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => NOW, grantsFor: () => Promise.resolve(new Set(grants)),
});
const range = { from: new Date('2026-06-07T12:00:00Z'), to: NOW }; // 10 jours
const hourly = (userId: string, channelId: string, iso: string, count: number, guildId = 'g1') =>
  db.prisma.messageHourly.create({ data: { guildId, userId, channelId, hour: new Date(iso), count } });

describe('communityAnalytics', () => {
  it('agrège la période, compare à la précédente et ignore les autres serveurs', async () => {
    await hourly('u1', 'c1', '2026-06-10T14:00:00Z', 10); // mercredi 14 h
    await hourly('u2', 'c1', '2026-06-10T14:00:00Z', 5);
    await hourly('u1', 'c2', '2026-06-11T09:00:00Z', 3);
    await hourly('u1', 'c1', '2026-06-01T10:00:00Z', 9); // période précédente
    await hourly('u9', 'c1', '2026-06-10T14:00:00Z', 99, 'autre');
    await db.prisma.memberSnapshot.create({ data: { guildId: 'g1', at: new Date('2026-06-12T00:00:00Z'), memberCount: 120, joins: 4, leaves: 1 } });
    await db.prisma.memberSnapshot.create({ data: { guildId: 'g1', at: new Date('2026-06-02T00:00:00Z'), memberCount: 110, joins: 2, leaves: 0 } });
    const res = await communityAnalytics(makeCtx(), actor, range);
    expect(res.current).toMatchObject({ messages: 18, activeMembers: 2, joins: 4, leaves: 1 });
    expect(res.previous).toMatchObject({ messages: 9, activeMembers: 1, joins: 2 });
    expect(res.topChannels).toEqual([{ channelId: 'c1', count: 15 }, { channelId: 'c2', count: 3 }]);
    expect(res.peak).toEqual({ hour: 14, weekday: 3 });
    expect(res.members).toEqual([{ day: '2026-06-12', memberCount: 120 }]);
    expect(changePct(res.current.messages, res.previous.messages)).toBe(100);
  });
  it('sans activité : pas de pic, variation nulle', async () => {
    const res = await communityAnalytics(makeCtx(), actor, range);
    expect(res.peak).toBeNull();
    expect(changePct(0, 0)).toBeNull();
  });
  it('valide la période et exige activity.read', async () => {
    await expect(communityAnalytics(makeCtx(), actor, { from: NOW, to: range.from })).rejects.toThrow(ValidationError);
    await expect(communityAnalytics(makeCtx(new Set()), actor, range)).rejects.toThrow(ForbiddenError);
  });
});
