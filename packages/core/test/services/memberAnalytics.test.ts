import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { getMemberAnalytics } from '../../src/services/memberAnalytics';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'mod' };
const U = 'alice';
const ctx = (grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => new Date('2026-06-10T00:00:00Z'), grantsFor: () => Promise.resolve(new Set(grants)),
});
const h = (iso: string, channelId: string, count: number) => db.prisma.messageHourly.create({ data: { guildId: 'g1', userId: U, channelId, hour: new Date(iso), count } });
const range = { from: new Date('2026-06-01T00:00:00Z'), to: new Date('2026-06-08T00:00:00Z') };

describe('getMemberAnalytics', () => {
  it('agrège par jour, heure, jour de semaine et salon depuis MessageHourly', async () => {
    await h('2026-06-01T10:00:00Z', 'c1', 4); // lundi
    await h('2026-06-01T11:00:00Z', 'c1', 1);
    await h('2026-06-02T10:00:00Z', 'c2', 5); // mardi
    const a = await getMemberAnalytics(ctx(), actor, U, range);
    expect(a.messages.total).toBe(10);
    expect(a.messages.byDay).toEqual([{ day: '2026-06-01', count: 5 }, { day: '2026-06-02', count: 5 }]);
    expect(a.messages.byHour[10]).toBe(9);
    expect(a.messages.byWeekday[1]).toBe(5);
    expect(a.messages.byWeekday[2]).toBe(5);
    expect(a.messages.topChannels[0]).toEqual({ channelId: 'c1', count: 5 });
  });
  it('compare deux périodes', async () => {
    await h('2026-06-02T10:00:00Z', 'c', 10);
    await h('2026-05-26T10:00:00Z', 'c', 4);
    const a = await getMemberAnalytics(ctx(), actor, U, { ...range, compareTo: { from: new Date('2026-05-25T00:00:00Z'), to: new Date('2026-06-01T00:00:00Z') } });
    expect(a.comparison?.messages).toEqual({ current: 10, previous: 4, diff: 6, pct: 150 });
  });
  it('compte le vocal et les sanctions', async () => {
    await db.prisma.voiceSession.create({ data: { guildId: 'g1', userId: U, channelId: 'v', startedAt: new Date('2026-06-03T10:00:00Z'), endedAt: new Date('2026-06-03T11:00:00Z'), durationSec: 3600 } });
    await db.prisma.sanction.create({ data: { guildId: 'g1', caseNumber: 1, type: 'WARN', targetId: U, moderatorId: 'm', source: 'dashboard', createdAt: new Date('2026-06-04T10:00:00Z') } });
    const a = await getMemberAnalytics(ctx(), actor, U, range);
    expect(a.voice).toMatchObject({ sessions: 1, totalSec: 3600 });
    expect(a.sanctionEvolution).toEqual([{ day: '2026-06-04', count: 1 }]);
  });
  it('un membre sans activité : totaux 0 et rien d’observé', async () => {
    const a = await getMemberAnalytics(ctx(), actor, U, range);
    expect(a.messages.total).toBe(0);
    expect(a.voice.totalSec).toBe(0);
    expect(a.observed.messagesSince).toBeNull();
  });
  it('observed.messagesSince = plus ancien événement', async () => {
    await db.prisma.messageEvent.create({ data: { guildId: 'g1', userId: U, channelId: 'c', messageId: 'm', kind: 'create', at: new Date('2026-05-30T00:00:00Z') } });
    expect((await getMemberAnalytics(ctx(), actor, U, range)).observed.messagesSince).toEqual(new Date('2026-05-30T00:00:00Z'));
  });
  it('refuse sans activity.read et les périodes invalides', async () => {
    await expect(getMemberAnalytics(ctx(DEFAULT_ROLES.READER), actor, U, range)).rejects.toThrow(ForbiddenError);
    await expect(getMemberAnalytics(ctx(), actor, U, { from: range.to, to: range.from })).rejects.toThrow(ValidationError);
  });
});
