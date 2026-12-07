import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { getMemberProfile } from '../../src/services/members';
import { getTimeline } from '../../src/services/timeline';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const U = '111111111111111111';
const gw = () => new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [{ id: U, username: 'alice', roleIds: [] }] });
const ctxFor = (grants: ReadonlySet<PermissionKey>): ServiceContext => ({
  prisma: db.prisma, gateway: gw(), bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => new Date('2026-06-01T12:00:00Z'), grantsFor: () => Promise.resolve(new Set(grants)),
});
const mod: Actor = { source: 'dashboard', discordUserId: 'mod' };

async function seed() {
  const at = new Date('2026-06-01T10:00:00Z');
  await db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'lead', source: 'dashboard', action: 'member.watch', targetId: U, reason: 'alt de X', newValue: { watchStatus: 'restricted' }, ip: '1.2.3.4', userAgent: 'UA', createdAt: at } });
  await db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'lead', source: 'dashboard', action: 'member.warn', targetId: U, reason: 'spam', createdAt: at } });
  await db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'mod', source: 'dashboard', action: 'member.note.add', targetId: U, createdAt: at } });
}

describe('portée des entrées d’audit rattachées à un membre', () => {
  it('la fiche ne renvoie ni IP, ni motif, ni valeurs internes, ni les actions des autres sans audit.export', async () => {
    await seed();
    const grants = new Set<PermissionKey>([...DEFAULT_ROLES.MODERATOR, 'log.read']);
    const p = await getMemberProfile(ctxFor(grants), mod, U);
    const json = JSON.stringify(p?.actions);
    expect(json).not.toContain('1.2.3.4');
    expect(json).not.toContain('alt de X');
    expect(p?.actions?.map((a) => a.action)).toEqual(['member.note.add']);
    expect(p?.staffInterventions).toBe(1);
  });

  it('un responsable (audit.export) voit les actions des autres mais pas les données internes sans member.profile', async () => {
    await seed();
    const grants = new Set<PermissionKey>([...DEFAULT_ROLES.MOD_LEAD].filter((g) => g !== 'member.profile'));
    const p = await getMemberProfile(ctxFor(grants), mod, U);
    expect(p?.actions?.map((a) => a.action).sort()).toEqual(['member.note.add', 'member.warn']);
  });

  it('la chronologie applique la même portée', async () => {
    await seed();
    const grants = new Set<PermissionKey>(DEFAULT_ROLES.MODERATOR);
    const page = await getTimeline(ctxFor(grants), mod, U, { limit: 50, categories: ['staff'] });
    expect(page.items.map((i) => i.type)).toEqual(['member.note.add']);
    const lead = await getTimeline(ctxFor(DEFAULT_ROLES.MOD_LEAD), mod, U, { limit: 50, categories: ['staff'] });
    expect(lead.items.map((i) => i.type).sort()).toEqual(['member.note.add', 'member.warn', 'member.watch']);
  });
});
