import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { getTimeline } from '../../src/services/timeline';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'mod' };
const U = 'alice';
const t = (m: number) => new Date(Date.UTC(2026, 5, 1, 12, m));

function makeCtx(grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD): ServiceContext {
  return {
    prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
    logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => t(59), grantsFor: () => Promise.resolve(new Set(grants)),
  };
}

async function seed() {
  const g = 'g1';
  await db.prisma.activityEvent.create({ data: { guildId: g, userId: U, type: 'member.join', at: t(0) } });
  await db.prisma.messageEvent.create({ data: { guildId: g, userId: U, channelId: 'c', messageId: 'm1', kind: 'create', length: 5, at: t(1) } });
  await db.prisma.voiceEvent.create({ data: { guildId: g, userId: U, kind: 'join', channelId: 'v', at: t(2) } });
  await db.prisma.roleChange.create({ data: { guildId: g, userId: U, roleId: 'r', kind: 'add', at: t(3) } });
  await db.prisma.nicknameChange.create({ data: { guildId: g, userId: U, oldNick: 'a', newNick: 'b', at: t(4) } });
  await db.prisma.sanction.create({ data: { guildId: g, caseNumber: 7, type: 'WARN', targetId: U, moderatorId: 'mod', source: 'dashboard', reason: 'spam', createdAt: t(5) } });
  await db.prisma.staffNote.create({ data: { guildId: g, targetId: U, authorId: 'mod', content: 'secret', createdAt: t(6) } });
  await db.prisma.auditLog.create({ data: { guildId: g, actorId: 'mod', source: 'dashboard', action: 'member.tag.add', targetId: U, createdAt: t(7) } });
  await db.prisma.auditLog.create({ data: { guildId: g, actorId: 'mod', source: 'dashboard', action: 'sensitive.read', targetId: U, createdAt: t(8) } });
}

describe('getTimeline', () => {
  it('fusionne les sources triées par date décroissante, sans exposer de contenu', async () => {
    await seed();
    const { items } = await getTimeline(makeCtx(), actor, U);
    expect(items.map((i) => i.category)).toEqual(['staff', 'note', 'sanction', 'nickname', 'role', 'voice', 'message', 'member']);
    expect(items.find((i) => i.category === 'sanction')?.caseNumber).toBe(7);
    expect(JSON.stringify(items)).not.toContain('secret');
  });
  it('filtre par catégorie, période et recherche', async () => {
    await seed();
    expect((await getTimeline(makeCtx(), actor, U, { categories: ['voice', 'role'] })).items.map((i) => i.category)).toEqual(['role', 'voice']);
    expect((await getTimeline(makeCtx(), actor, U, { from: t(3), to: t(5) })).items).toHaveLength(3);
    const s = await getTimeline(makeCtx(), actor, U, { search: 'spam' });
    expect(s.items.map((i) => i.category)).toEqual(['sanction']);
  });
  it('pagine par curseur des événements simultanés sans doublon ni trou', async () => {
    for (let i = 0; i < 7; i++) await db.prisma.messageEvent.create({ data: { guildId: 'g1', userId: U, channelId: 'c', messageId: `m${i}`, kind: 'create', at: t(1) } });
    await db.prisma.voiceEvent.create({ data: { guildId: 'g1', userId: U, kind: 'join', at: t(1) } });
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await getTimeline(makeCtx(), actor, U, { limit: 3, cursor });
      ids.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(ids).toHaveLength(8);
    expect(new Set(ids).size).toBe(8);
  });
  it('masque les notes sans member.note', async () => {
    await seed();
    const grants = new Set(DEFAULT_ROLES.MODERATOR);
    grants.delete('member.note');
    const { items } = await getTimeline(makeCtx(grants), actor, U);
    expect(items.some((i) => i.category === 'note')).toBe(false);
  });
  it('refuse sans activity.read', async () => {
    await expect(getTimeline(makeCtx(DEFAULT_ROLES.READER), actor, U)).rejects.toThrow(ForbiddenError);
  });
  it('rend une page en moins de 500 ms sur 50 000 événements', async () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => ({ guildId: 'g1', userId: U, channelId: 'c', messageId: `x${i}`, kind: 'create', at: new Date(t(0).getTime() - i * 1000) }));
    for (let i = 0; i < rows.length; i += 10_000) await db.prisma.messageEvent.createMany({ data: rows.slice(i, i + 10_000) });
    const start = performance.now();
    const page = await getTimeline(makeCtx(), actor, U, { limit: 50 });
    expect(page.items).toHaveLength(50);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
