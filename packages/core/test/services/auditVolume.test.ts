import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES } from '../../src/permissions';
import { searchAudit } from '../../src/services/auditLogs';
import { searchMembers } from '../../src/services/memberSearch';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'admin' };
const ctx = (): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => new Date('2026-06-01T00:00:00Z'), grantsFor: () => Promise.resolve(new Set(DEFAULT_ROLES.ADMIN)),
});

describe('volumétrie', () => {
  it('pagine un million d’entrées d’audit et des dizaines de milliers de membres en moins de 2 s au total', async () => {
    await db.prisma.$executeRawUnsafe(`
      INSERT INTO "AuditLog" (id, "guildId", "actorId", source, action, "targetId", outcome, "createdAt")
      SELECT 'a' || i, 'g1', 'mod' || (i % 20), 'dashboard', 'member.warn', 'u' || (i % 5000), 'success', timestamp '2026-01-01' + (i || ' seconds')::interval
      FROM generate_series(1, 1000000) AS i`);
    await db.prisma.$executeRawUnsafe(`
      INSERT INTO "MemberProfile" ("guildId", "userId", username, "roleIds", "joinedAt", "updatedAt")
      SELECT 'g1', 'u' || i, 'user' || i, ARRAY[]::text[], timestamp '2025-01-01' + (i || ' minutes')::interval, now()
      FROM generate_series(1, 50000) AS i`);

    const t0 = performance.now();
    const first = await searchAudit(ctx(), actor, { limit: 50 });
    const deep = await searchAudit(ctx(), actor, { limit: 50, ...(first.nextCursor ? { cursor: first.nextCursor } : {}) });
    const filtered = await searchAudit(ctx(), actor, { actorId: 'mod3', limit: 50 });
    const members = await searchMembers(ctx(), actor, {}, { limit: 25 });
    const elapsed = performance.now() - t0;
    expect(first.items).toHaveLength(50);
    expect(deep.items).toHaveLength(50);
    expect(filtered.items.every((r) => r.actorId === 'mod3')).toBe(true);
    expect(members.items).toHaveLength(25);
    expect(elapsed).toBeLessThan(2000);
  }, 120_000);
});
