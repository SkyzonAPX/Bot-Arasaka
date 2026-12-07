import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { ServiceContext } from '../../src/context';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { JobRegistry, runDueJobs, schedule } from '../../src/services/scheduler';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const clock = { now: new Date('2026-01-01T12:00:00Z') };

function makeCtx(): ServiceContext {
  return {
    prisma: db.prisma,
    gateway: new FakeGateway({ ownerId: 'o', botId: 'b' }),
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date(clock.now),
    grantsFor: () => Promise.resolve(new Set()),
  };
}

const minutes = (n: number) => new Date(clock.now.getTime() + n * 60_000);

describe('planificateur', () => {
  it('exécute un job échu, une seule fois, même avec deux exécuteurs concurrents', async () => {
    const ctx = makeCtx();
    const seen: string[] = [];
    const jobs = new JobRegistry();
    jobs.register('demo', async (_c, payload) => {
      await new Promise((r) => setTimeout(r, 30));
      seen.push((payload as { n: string }).n);
    });
    for (const n of ['a', 'b', 'c']) await schedule(ctx, { type: 'demo', runAt: minutes(-1), payload: { n } });
    const [x, y] = await Promise.all([runDueJobs(ctx, jobs), runDueJobs(ctx, jobs)]);
    expect(x + y).toBe(3);
    expect(seen.sort()).toEqual(['a', 'b', 'c']);
    expect(await db.prisma.scheduledJob.count({ where: { status: 'done' } })).toBe(3);
  });

  it('exécute au démarrage un job échu pendant l’arrêt', async () => {
    const ctx = makeCtx();
    const jobs = new JobRegistry();
    let ran = 0;
    jobs.register('late', () => void ran++);
    await schedule(ctx, { type: 'late', runAt: new Date('2025-12-01T00:00:00Z'), payload: {} });
    expect(await runDueJobs(ctx, jobs)).toBe(1);
    expect(ran).toBe(1);
  });

  it('n’exécute pas un job futur', async () => {
    const ctx = makeCtx();
    const jobs = new JobRegistry();
    jobs.register('later', () => undefined);
    await schedule(ctx, { type: 'later', runAt: minutes(10), payload: {} });
    expect(await runDueJobs(ctx, jobs)).toBe(0);
  });

  it('dedupeKey n’insère pas de doublon', async () => {
    const ctx = makeCtx();
    await schedule(ctx, { type: 'x', runAt: minutes(1), payload: {}, dedupeKey: 'k' });
    await schedule(ctx, { type: 'x', runAt: minutes(1), payload: {}, dedupeKey: 'k' });
    expect(await db.prisma.scheduledJob.count()).toBe(1);
  });

  it('réessaie un job en échec avec délai, puis le marque failed après 5 tentatives', async () => {
    const ctx = makeCtx();
    const jobs = new JobRegistry();
    let calls = 0;
    jobs.register('flaky', () => {
      calls++;
      throw new Error('boom');
    });
    await schedule(ctx, { type: 'flaky', runAt: minutes(-1), payload: {} });
    for (let i = 0; i < 5; i++) {
      await runDueJobs(ctx, jobs);
      clock.now = minutes(60 * 24);
    }
    const job = await db.prisma.scheduledJob.findFirstOrThrow();
    expect(calls).toBe(5);
    expect(job.status).toBe('failed');
    expect(job.lastError).toContain('boom');
    expect(await runDueJobs(ctx, jobs)).toBe(0);
    clock.now = new Date('2026-01-01T12:00:00Z');
  });

  it('un échec n’est pas rejoué immédiatement', async () => {
    const ctx = makeCtx();
    const jobs = new JobRegistry();
    let calls = 0;
    jobs.register('once', () => {
      calls++;
      if (calls === 1) throw new Error('first');
    });
    await schedule(ctx, { type: 'once', runAt: minutes(-1), payload: {} });
    await runDueJobs(ctx, jobs);
    expect(await runDueJobs(ctx, jobs)).toBe(0);
    clock.now = minutes(5);
    expect(await runDueJobs(ctx, jobs)).toBe(1);
    expect((await db.prisma.scheduledJob.findFirstOrThrow()).status).toBe('done');
    clock.now = new Date('2026-01-01T12:00:00Z');
  });

  it('marque failed un job sans gestionnaire', async () => {
    const ctx = makeCtx();
    await schedule(ctx, { type: 'orphan', runAt: minutes(-1), payload: {} });
    await runDueJobs(ctx, new JobRegistry());
    const job = await db.prisma.scheduledJob.findFirstOrThrow();
    expect(job.status).toBe('failed');
    expect(job.lastError).toMatch(/gestionnaire/);
  });

  it('reprend un job resté « running » après un arrêt brutal', async () => {
    const ctx = makeCtx();
    const jobs = new JobRegistry();
    let ran = 0;
    jobs.register('crashed', () => void ran++);
    await db.prisma.scheduledJob.create({
      data: { guildId: 'g1', type: 'crashed', runAt: minutes(-30), payload: {}, status: 'running', attempts: 1, lockedAt: minutes(-20) },
    });
    expect(await runDueJobs(ctx, jobs)).toBe(1);
    expect(ran).toBe(1);
  });
});
