import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { exportMembers, resolveBulkTargets, searchMembers } from '../../src/services/memberSearch';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const NOW = new Date('2026-06-30T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const actor: Actor = { source: 'dashboard', discordUserId: 'mod' };
const ctx = (grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => NOW, grantsFor: () => Promise.resolve(new Set(grants)),
});
const member = (userId: string, o: Record<string, unknown> = {}) =>
  db.prisma.memberProfile.create({ data: { guildId: 'g1', userId, username: userId, roleIds: [], joinedAt: daysAgo(100), ...o } });
const ids = async (f: Parameters<typeof searchMembers>[2], c = ctx()) => (await searchMembers(c, actor, { sort: 'name', ...f })).items.map((i) => i.userId);
const sanction = (targetId: string, i: number, extra: Record<string, unknown> = {}) =>
  db.prisma.sanction.create({ data: { guildId: 'g1', caseNumber: i, type: 'WARN', targetId, moderatorId: 'm', source: 'dashboard', ...extra } });

describe('searchMembers', () => {
  it('chaque filtre isolé', async () => {
    await member('new', { joinedAt: daysAgo(3) });
    await member('old', { joinedAt: daysAgo(400), roleIds: ['r1'], category: 'VIP', messageCount: 50, lastActivityAt: daysAgo(1) });
    await member('gone', { leftAt: daysAgo(2) });
    await sanction('old', 1); await sanction('old', 2); await sanction('old', 3); await sanction('old', 4);
    await db.prisma.sanction.create({ data: { guildId: 'g1', caseNumber: 9, type: 'TIMEOUT', status: 'ACTIVE', targetId: 'new', moderatorId: 'm', source: 'dashboard', expiresAt: daysAgo(-1) } });
    await db.prisma.memberTag.create({ data: { guildId: 'g1', userId: 'new', tag: 'suivi', createdBy: 'm' } });
    await db.prisma.staffNote.create({ data: { guildId: 'g1', targetId: 'gone', authorId: 'm', content: 'x' } });
    await db.prisma.voiceSession.create({ data: { guildId: 'g1', userId: 'old', channelId: 'v', startedAt: daysAgo(5) } });
    expect(await ids({ query: 'ol' })).toEqual(['old']);
    expect(await ids({})).toHaveLength(3);
    expect(await ids({ joinedAfter: daysAgo(7) })).toEqual(['new']);
    expect(await ids({ joinedBefore: daysAgo(200) })).toEqual(['old']);
    expect(await ids({ minTenureDays: 200 })).toEqual(['old']);
    expect(await ids({ minSanctions: 4 })).toEqual(['old']);
    expect(await ids({ minWarns: 4 })).toEqual(['old']);
    expect(await ids({ hasActiveTimeout: true })).toEqual(['new']);
    expect(await ids({ tag: 'suivi' })).toEqual(['new']);
    expect(await ids({ category: 'VIP' })).toEqual(['old']);
    expect(await ids({ hasNote: true })).toEqual(['gone']);
    expect(await ids({ minMessages: 10 })).toEqual(['old']);
    expect(await ids({ hasVoice: true })).toEqual(['old']);
    expect(await ids({ status: 'left' })).toEqual(['gone']);
    expect(await ids({ status: 'present' })).toEqual(['new', 'old']);
  });
  it('combine les filtres en ET (« rejoint depuis 7 j » + « avec note »)', async () => {
    await member('a', { joinedAt: daysAgo(2) });
    await member('b', { joinedAt: daysAgo(2) });
    await db.prisma.staffNote.create({ data: { guildId: 'g1', targetId: 'a', authorId: 'm', content: 'x' } });
    expect(await ids({ joinedAfter: daysAgo(7), hasNote: true })).toEqual(['a']);
  });
  it('recherche par rôle', async () => {
    await member('a', { roleIds: ['12345'] });
    await member('b');
    expect(await ids({ roleId: '12345' })).toEqual(['a']);
  });
  it('inactiveForDays inclut les membres sans activité enregistrée', async () => {
    await member('never');
    await member('recent', { lastActivityAt: daysAgo(2) });
    await member('stale', { lastActivityAt: daysAgo(60) });
    expect(await ids({ inactiveForDays: 30 })).toEqual(['never', 'stale']);
  });
  it('pagine par curseur et ne calcule le total que sur demande', async () => {
    for (let i = 0; i < 5; i++) await member(`m${i}`);
    const p1 = await searchMembers(ctx(), actor, { sort: 'name' }, { limit: 2 });
    expect(p1.total).toBeNull();
    const p2 = await searchMembers(ctx(), actor, { sort: 'name' }, { limit: 2, cursor: p1.nextCursor ?? undefined, withTotal: true });
    expect(p2.items.map((i) => i.userId)).toEqual(['m2', 'm3']);
    expect(p2.total).toBe(5);
    await expect(searchMembers(ctx(), actor, {}, { cursor: 'zzz' })).rejects.toThrow(ValidationError);
  });
  it('refuse un filtre qui expose une donnée interne sans la permission', async () => {
    await expect(searchMembers(ctx(DEFAULT_ROLES.READER), actor, { hasNote: true })).rejects.toThrow(ForbiddenError);
    await expect(searchMembers(ctx(DEFAULT_ROLES.MODERATOR), actor, { category: 'VIP' })).rejects.toThrow(ForbiddenError);
  });
});

describe('exportMembers', () => {
  it('exige activity.export', async () => {
    await expect(exportMembers(ctx(DEFAULT_ROLES.MODERATOR), actor, {})).rejects.toThrow(ForbiddenError);
  });
  it('omet les colonnes que l’acteur ne peut pas voir, neutralise les formules et audite', async () => {
    await member('=cmd', { username: '=cmd|calc' });
    await db.prisma.staffNote.create({ data: { guildId: 'g1', targetId: '=cmd', authorId: 'm', content: 'x' } });
    const grants = new Set(DEFAULT_ROLES.MOD_LEAD);
    grants.delete('member.note');
    const out = await exportMembers(ctx(grants), actor, {});
    expect(out.body.split('\n')[0]).not.toContain('notes');
    expect(out.body).toContain("'=cmd|calc");
    const full = await exportMembers(ctx(), actor, {});
    expect(full.body.split('\n')[0]).toContain('notes');
    expect(await db.prisma.auditLog.count({ where: { action: 'members.export' } })).toBe(2);
  });
});

describe('resolveBulkTargets', () => {
  it('renvoie les cibles (≤ 25) ou refuse un filtre trop large', async () => {
    for (let i = 0; i < 26; i++) await member(`m${String(i).padStart(2, '0')}`, { category: i < 3 ? 'x' : 'y' });
    expect(await resolveBulkTargets(ctx(), actor, { category: 'x' })).toHaveLength(3);
    await expect(resolveBulkTargets(ctx(), actor, { category: 'y' })).resolves.toHaveLength(23);
    await expect(resolveBulkTargets(ctx(), actor, {})).rejects.toThrow(ValidationError);
  });
});

describe('lookupMembers', () => {
  it('résout les identifiants connus, ignore les invalides et exige member.view', async () => {
    const { lookupMembers } = await import('../../src/services/memberSearch');
    await member('11111111111111111', { displayName: 'Alice' });
    await member('22222222222222222', { erasedAt: NOW });
    const out = await lookupMembers(ctx(), actor, ['11111111111111111', '22222222222222222', 'system', "x'; --"]);
    expect(out.map((m) => m.userId)).toEqual(['11111111111111111']);
    expect(out[0]?.displayName).toBe('Alice');
    await expect(lookupMembers(ctx(new Set()), actor, ['11111111111111111'])).rejects.toBeInstanceOf(ForbiddenError);
  });
});
