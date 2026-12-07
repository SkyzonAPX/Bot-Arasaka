import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { moderationInsights, riskScore, suggestAction } from '../../src/services/moderationInsights';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'lead' };
const NOW = new Date('2026-06-17T12:00:00Z');
const makeCtx = (grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => NOW, grantsFor: () => Promise.resolve(new Set(grants)),
});
let n = 0;
const sanction = (targetId: string, type: 'WARN' | 'TIMEOUT' | 'KICK' | 'BAN', daysAgo: number, extra: Record<string, unknown> = {}) =>
  db.prisma.sanction.create({
    data: { guildId: 'g1', caseNumber: ++n, type, status: 'DONE', targetId, moderatorId: 'm1', source: 'dashboard', createdAt: new Date(NOW.getTime() - daysAgo * 86_400_000), ...extra },
  });

describe('suggestAction / riskScore', () => {
  const base = { warns: 0, timeouts: 0, kicks: 0, bans: 0, hasActive: false };
  it('escalade selon l’historique', () => {
    expect(suggestAction(base).action).toBe('none');
    expect(suggestAction({ ...base, warns: 1 }).action).toBe('warn');
    expect(suggestAction({ ...base, warns: 3 }).action).toBe('timeout');
    expect(suggestAction({ ...base, timeouts: 2 }).action).toBe('kick');
    expect(suggestAction({ ...base, kicks: 1, warns: 2 }).action).toBe('ban');
    expect(suggestAction({ ...base, bans: 1 }).action).toBe('review');
  });
  it('score borné entre 0 et 100', () => {
    expect(riskScore(base)).toBe(0);
    expect(riskScore({ ...base, bans: 5 })).toBe(100);
  });
});

describe('moderationInsights', () => {
  it('identifie les récidivistes, ignore les sanctions annulées et calcule la tendance', async () => {
    await sanction('u1', 'WARN', 5); await sanction('u1', 'WARN', 10); await sanction('u1', 'TIMEOUT', 20);
    await sanction('u2', 'WARN', 3);
    await sanction('u3', 'WARN', 4); await sanction('u3', 'WARN', 6, { status: 'REVERTED' });
    await sanction('u1', 'WARN', 120); // période précédente (90–180 j)
    const res = await moderationInsights(makeCtx(), actor, { days: 90 });
    expect(res.offenders.map((o) => o.userId)).toEqual(['u1']);
    expect(res.offenders[0]).toMatchObject({ warns: 2, timeouts: 1, incidents: 3 });
    expect(res.totals).toEqual({ incidents: 5, distinctMembers: 3, repeatOffenders: 1 });
    expect(res.trend).toEqual({ current: 5, previous: 1, changePct: 400 });
    expect(res.moderators).toEqual([{ moderatorId: 'm1', count: 5 }]);
  });
  it('valide la période et exige sanction.view', async () => {
    await expect(moderationInsights(makeCtx(), actor, { days: 2 })).rejects.toThrow(ValidationError);
    await expect(moderationInsights(makeCtx(new Set()), actor)).rejects.toThrow(ForbiddenError);
  });
});
