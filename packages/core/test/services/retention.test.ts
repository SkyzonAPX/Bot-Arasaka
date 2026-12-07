import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, NotFoundError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as retention from '../../src/services/retention';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const NOW = new Date('2026-06-01T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const admin: Actor = { source: 'dashboard', discordUserId: 'admin' };
const U = '555555';

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'owner', botId: 'bot', roles: [],
    members: [{ id: 'owner' }, { id: 'bot', isBot: true }, { id: 'admin' }, { id: U, username: 'Alice' }],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [],
    now: () => NOW, grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return ctx;
}

const msg = (id: string, createdAt: Date, authorId = U) => db.prisma.messageLog.create({ data: { guildId: 'g1', messageId: id, channelId: 'c', authorId, content: 'secret', createdAt } });

describe('purgeExpired', () => {
  it('supprime les messages de 31 jours, conserve ceux de 29 jours', async () => {
    await msg('old', daysAgo(31));
    await msg('new', daysAgo(29));
    expect((await retention.purgeExpired(makeCtx())).messages).toBe(1);
    expect((await db.prisma.messageLog.findMany()).map((m) => m.messageId)).toEqual(['new']);
  });

  it('supprime les journaux de plus de 180 jours seulement', async () => {
    await db.prisma.logEntry.create({ data: { guildId: 'g1', category: 'ban', summary: 'vieux', createdAt: daysAgo(181) } });
    await db.prisma.logEntry.create({ data: { guildId: 'g1', category: 'ban', summary: 'récent', createdAt: daysAgo(100) } });
    expect((await retention.purgeExpired(makeCtx())).logs).toBe(1);
    expect(await db.prisma.logEntry.count()).toBe(1);
  });
});

describe('eraseMemberData', () => {
  async function seed() {
    await db.prisma.memberProfile.create({ data: { guildId: 'g1', userId: U, username: 'Alice', displayName: 'Ali', avatar: 'https://a/b.png', roleIds: ['r1'] } });
    await msg('m1', daysAgo(1));
    await db.prisma.staffNote.create({ data: { guildId: 'g1', targetId: U, authorId: 'admin', content: 'note perso' } });
    await db.prisma.sanction.create({ data: { guildId: 'g1', caseNumber: 7, type: 'WARN', targetId: U, moderatorId: 'admin', reason: 'spam', source: 'dashboard' } });
  }

  it('retire noms, contenus et notes mais garde le numéro de cas', async () => {
    await seed();
    const { erasedRef } = await retention.eraseMemberData(makeCtx(), admin, U);
    const profile = await db.prisma.memberProfile.findUniqueOrThrow({ where: { guildId_userId: { guildId: 'g1', userId: U } } });
    expect(profile).toMatchObject({ username: 'effacé', displayName: null, avatar: null, roleIds: [] });
    expect(profile.erasedAt).not.toBeNull();
    expect((await db.prisma.messageLog.findFirstOrThrow()).content).toBe('[effacé]');
    expect(await db.prisma.staffNote.count()).toBe(0);
    const sanction = await db.prisma.sanction.findFirstOrThrow();
    expect(sanction.caseNumber).toBe(7);
    expect(sanction.targetId).toBe(erasedRef);
    expect(sanction.targetId).not.toContain(U);
  });

  it('la trace d’audit ne contient pas l’identifiant d’origine', async () => {
    await seed();
    await retention.eraseMemberData(makeCtx(), admin, U);
    const row = await db.prisma.auditLog.findFirstOrThrow({ where: { action: 'privacy.erase' } });
    expect(JSON.stringify(row)).not.toContain(U);
    expect(row.targetId?.startsWith('erased:')).toBe(true);
  });

  it('refusé sans access.manage (modérateur), pour le bot et pour les inconnus', async () => {
    await seed();
    await expect(retention.eraseMemberData(makeCtx(['member.view', 'member.warn']), admin, U)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(retention.eraseMemberData(makeCtx(), admin, 'bot')).rejects.toBeInstanceOf(ValidationError);
    await expect(retention.eraseMemberData(makeCtx(), admin, '999999')).rejects.toBeInstanceOf(NotFoundError);
    expect((await db.prisma.messageLog.findFirstOrThrow()).content).toBe('secret');
  });
});

describe('correctifs de revue', () => {
  it('refuse l’effacement d’un membre ayant une sanction active', async () => {
    await db.prisma.sanction.create({ data: { guildId: 'g1', caseNumber: 1, type: 'BAN', status: 'ACTIVE', targetId: U, moderatorId: 'admin', source: 'dashboard' } });
    await expect(retention.eraseMemberData(makeCtx(), admin, U)).rejects.toThrow(/sanction active/);
  });

  it('vide before/after/meta des entrées d’audit visant le membre', async () => {
    await msg('m1', daysAgo(1));
    await db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'admin', source: 'dashboard', action: 'x', targetId: U, before: { name: 'Alice' }, meta: { userId: U } } });
    await retention.eraseMemberData(makeCtx(), admin, U);
    const row = await db.prisma.auditLog.findFirstOrThrow({ where: { action: 'x' } });
    expect(JSON.stringify(row)).not.toContain('Alice');
    expect(JSON.stringify(row)).not.toContain(U);
  });
});
