import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import { detectAuditAnomalies, isSpike } from '../../src/services/auditAnomalies';
import { listNotifications, markNotificationsSeen } from '../../src/services/notifications';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'lead' };
const NOW = new Date('2026-06-17T12:00:00Z');
const makeCtx = (grants: ReadonlySet<PermissionKey> = new Set(ALL_PERMISSIONS)): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => NOW, grantsFor: () => Promise.resolve(new Set(grants)),
});
const logs = (actorId: string, action: string, n: number, hoursAgo: number, extra: Record<string, unknown> = {}) =>
  db.prisma.auditLog.createMany({ data: Array.from({ length: n }, () => ({ guildId: 'g1', actorId, source: 'dashboard', action, createdAt: new Date(NOW.getTime() - hoursAgo * 3_600_000), ...extra })) });

describe('détection d’opérations inhabituelles', () => {
  it('isSpike : seuil minimal et facteur', () => {
    expect(isSpike(9, 0)).toBe(false);
    expect(isSpike(10, 0)).toBe(true);
    expect(isSpike(10, 5)).toBe(false);
    expect(isSpike(30, 10)).toBe(true);
  });
  it('signale un pic de modération par rapport au rythme habituel, pas un rythme normal', async () => {
    await logs('m1', 'moderation.warn', 12, 2); // 12 en 24 h
    await logs('m1', 'moderation.warn', 56, 24 * 10); // ~2/jour habituellement → seuil 6… 12 ≥ 6 : pic
    await logs('m2', 'moderation.warn', 12, 2);
    await logs('m2', 'moderation.warn', 560, 24 * 10); // ~20/jour : 12 n'est pas un pic
    const res = await detectAuditAnomalies(makeCtx());
    expect(res.map((a) => [a.kind, a.actorId])).toEqual([['staff_spike', 'm1']]);
  });
  it('signale les refus de permission répétés mais pas les actions refusées ni automatiques', async () => {
    await logs('x', 'permission.denied', 5, 1, { outcome: 'denied' });
    await logs('y', 'permission.denied', 4, 1, { outcome: 'denied' });
    await logs('z', 'moderation.warn', 20, 1, { outcome: 'denied' });
    await logs('bot', 'moderation.timeout', 20, 1, { source: 'automod' });
    const res = await detectAuditAnomalies(makeCtx());
    expect(res.map((a) => [a.kind, a.actorId])).toEqual([['denied_burst', 'x']]);
  });
  it('apparaît dans les notifications (audit.read) et redevient lu après consultation', async () => {
    await db.prisma.user.create({ data: { id: 'lead', username: 'lead' } });
    await logs('x', 'permission.denied', 6, 1, { outcome: 'denied' });
    const ctx = makeCtx();
    expect((await listNotifications(ctx, actor)).items.map((i) => i.kind)).toEqual(['audit']);
    expect((await listNotifications(makeCtx(new Set<PermissionKey>(['ticket.read'])), actor)).items).toEqual([]);
    await markNotificationsSeen({ ...ctx, now: () => new Date(NOW.getTime() + 1000) }, actor);
    expect((await listNotifications(ctx, actor)).unread).toBe(0);
  });
});
