import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { listNotifications, markNotificationsSeen } from '../../src/services/notifications';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'lead' };
let now = new Date('2026-06-17T12:00:00Z');
const makeCtx = (grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => now, grantsFor: () => Promise.resolve(new Set(grants)),
});

async function seed() {
  await db.prisma.user.create({ data: { id: 'lead', username: 'lead' } });
  const d = (h: number) => new Date(now.getTime() - h * 3_600_000);
  await db.prisma.securityEvent.create({ data: { guildId: 'g1', kind: 'raid', level: 'critical', summary: 'Raid détecté', createdAt: d(2) } });
  await db.prisma.securityEvent.create({ data: { guildId: 'g1', kind: 'x', level: 'info', summary: 'ignoré', createdAt: d(1) } });
  await db.prisma.securityEvent.create({ data: { guildId: 'g1', kind: 'old', level: 'warning', summary: 'trop ancien', createdAt: d(24 * 10) } });
  const cat = await db.prisma.ticketCategory.create({ data: { guildId: 'g1', name: 'Support' } });
  await db.prisma.ticket.create({ data: { guildId: 'g1', number: 1, categoryId: cat.id, openerId: 'u', subject: 'Aide', createdAt: d(3) } });
  await db.prisma.ticket.create({ data: { guildId: 'g1', number: 2, categoryId: cat.id, openerId: 'u', assigneeId: 'm' } });
}

describe('notifications', () => {
  it('liste alertes récentes graves et tickets sans responsable, tout est non lu au départ', async () => {
    await seed();
    const res = await listNotifications(makeCtx(), actor);
    expect(res.items.map((i) => i.title)).toEqual(['Alerte sécurité · raid', 'Ticket #1 sans responsable']);
    expect(res.unread).toBe(2);
  });
  it('marquer comme lu remet le compteur à zéro puis une nouvelle alerte redevient non lue', async () => {
    await seed();
    await markNotificationsSeen(makeCtx(), actor);
    expect((await listNotifications(makeCtx(), actor)).unread).toBe(0);
    now = new Date(now.getTime() + 60_000);
    await db.prisma.securityEvent.create({ data: { guildId: 'g1', kind: 'raid2', level: 'warning', summary: 'nouveau', createdAt: now } });
    expect((await listNotifications(makeCtx(), actor)).unread).toBe(1);
  });
  it('ne montre que ce que les permissions autorisent', async () => {
    await seed();
    expect((await listNotifications(makeCtx(new Set()), actor)).items).toEqual([]);
    const t = await listNotifications(makeCtx(new Set<PermissionKey>(['ticket.read'])), actor);
    expect(t.items.map((i) => i.kind)).toEqual(['ticket']);
  });
  it('signale les tâches en échec ou en retard pour bot.settings uniquement, pas les tâches saines', async () => {
    const at = (min: number) => new Date(now.getTime() - min * 60_000);
    const job = (type: string, status: string, runAt: Date, lastError?: string) => db.prisma.scheduledJob.create({ data: { guildId: 'g1', type, status, runAt, lastError: lastError ?? null } });
    await job('sanction.expire', 'failed', at(60), 'Discord indisponible');
    await job('role.remove', 'pending', at(30));
    await job('role.remove', 'pending', at(2)); // pas encore en retard
    await job('poll.close', 'done', at(60));
    const res = await listNotifications(makeCtx(new Set<PermissionKey>(['bot.settings'])), actor);
    expect(res.items.map((i) => [i.kind, i.level]).sort()).toEqual([['system', 'critical'], ['system', 'warning']]);
    expect((await listNotifications(makeCtx(new Set<PermissionKey>(['ticket.read'])), actor)).items).toEqual([]);
  });
  it('inclut les signalements ouverts pour sanction.view uniquement', async () => {
    await db.prisma.report.createMany({ data: [
      { guildId: 'g1', number: 1, reporterId: 'r', targetId: 't', reason: 'Insultes', createdAt: now },
      { guildId: 'g1', number: 2, reporterId: 'r', targetId: 't2', reason: 'Spam', status: 'handled', createdAt: now },
    ] });
    expect((await listNotifications(makeCtx(new Set<PermissionKey>(['sanction.view'])), actor)).items.map((i) => i.title)).toEqual(['Signalement n°1 à examiner']);
    expect((await listNotifications(makeCtx(new Set<PermissionKey>(['ticket.read'])), actor)).items).toEqual([]);
  });
});
