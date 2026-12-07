import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityIngestor } from '../../src/activity/ingestor';
import type { ServiceContext } from '../../src/context';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const ctx = (): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => new Date(), grantsFor: () => Promise.resolve(new Set()),
});
const at = new Date('2026-06-01T12:00:00Z');
const voice = (i: number) => ({ table: 'voiceEvent' as const, data: { guildId: 'g1', userId: `u${i}`, kind: 'join', at } });

describe('ActivityIngestor', () => {
  it('écrit 1 000 éléments par lots de batchSize', async () => {
    const c = ctx();
    const ing = new ActivityIngestor(c, { batchSize: 250 });
    for (let i = 0; i < 1000; i++) expect(ing.enqueue(voice(i))).toBe(true);
    await ing.flush();
    expect(ing.stats.batches).toBe(4);
    expect(await db.prisma.voiceEvent.count()).toBe(1000);
    expect(ing.stats.written).toBe(1000);
  });

  it('écrit un doublon une seule fois', async () => {
    const ing = new ActivityIngestor(ctx());
    const m = { table: 'messageEvent' as const, data: { guildId: 'g1', userId: 'u', channelId: 'c', messageId: 'm1', kind: 'create', at } };
    ing.enqueue(m); ing.enqueue(m);
    await ing.flush();
    ing.enqueue(m);
    await ing.flush();
    expect(await db.prisma.messageEvent.count()).toBe(1);
  });

  it('stop() vide la file', async () => {
    const ing = new ActivityIngestor(ctx(), { flushMs: 60_000 });
    ing.start();
    ing.enqueue(voice(1));
    await ing.stop();
    expect(await db.prisma.voiceEvent.count()).toBe(1);
  });

  it('une erreur remet le lot en file puis réussit au flush suivant', async () => {
    const c = ctx();
    let fail = true;
    const real = c.prisma.voiceEvent;
    const flaky = { createMany: (a: Parameters<typeof real.createMany>[0]) => { if (fail) { fail = false; return Promise.reject(new Error('db down')); } return real.createMany(a); } };
    const ing = new ActivityIngestor({ ...c, prisma: { voiceEvent: flaky } as unknown as typeof c.prisma });
    ing.enqueue(voice(1));
    await ing.flush();
    expect(ing.stats.failed).toBe(1);
    expect(await db.prisma.voiceEvent.count()).toBe(0);
    await ing.flush();
    expect(await db.prisma.voiceEvent.count()).toBe(1);
  });

  it('refuse quand la file est pleine et compte les pertes', () => {
    const ing = new ActivityIngestor(ctx(), { maxQueue: 2 });
    expect(ing.enqueue(voice(1))).toBe(true);
    expect(ing.enqueue(voice(2))).toBe(true);
    expect(ing.enqueue(voice(3))).toBe(false);
    expect(ing.stats.dropped).toBe(1);
  });

  it('enqueue est synchrone', () => {
    const r = new ActivityIngestor(ctx()).enqueue(voice(1));
    expect(typeof r).toBe('boolean');
  });
});
