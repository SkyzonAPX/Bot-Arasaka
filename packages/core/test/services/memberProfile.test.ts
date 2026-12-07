import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, HierarchyError, NotFoundError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import * as members from '../../src/services/members';
import * as mp from '../../src/services/memberProfile';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'mod' };
const lead = DEFAULT_ROLES.MOD_LEAD;
const moderator = DEFAULT_ROLES.MODERATOR;
const reader = DEFAULT_ROLES.READER;

function makeCtx(grants: ReadonlySet<PermissionKey> = lead) {
  const gw = new FakeGateway({
    ownerId: 'owner', botId: 'bot',
    roles: [
      { id: 'r-bot', name: 'Bot', position: 50 },
      { id: 'r-high', name: 'Haut', position: 30 },
      { id: 'r-mod', name: 'Mod', position: 20 },
      { id: 'r-low', name: 'Bas', position: 2 },
      { id: 'r-low2', name: 'Bas2', position: 3 },
    ],
    members: [
      { id: 'owner' }, { id: 'bot', roleIds: ['r-bot'], isBot: true },
      { id: 'mod', roleIds: ['r-mod'] }, { id: 'alice', username: 'Alice', roleIds: ['r-low'] },
    ],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: ['mod'],
    now: () => new Date('2026-03-01T12:00:00Z'), grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}

describe('étiquettes', () => {
  it('ajout et retrait audités avec ancienne et nouvelle valeur', async () => {
    const { ctx } = makeCtx();
    expect(await mp.addTag(ctx, actor, { userId: 'alice', tag: 'Suspect' })).toEqual(['suspect']);
    expect(await mp.removeTag(ctx, actor, { userId: 'alice', tag: 'suspect' })).toEqual([]);
    const rows = await db.prisma.auditLog.findMany({ where: { action: { startsWith: 'member.tag' } }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => [r.oldValue, r.newValue])).toEqual([[{ tags: [] }, { tags: ['suspect'] }], [{ tags: ['suspect'] }, { tags: [] }]]);
  });
  it('refuse une étiquette invalide et la 21e', async () => {
    const { ctx } = makeCtx();
    await expect(mp.addTag(ctx, actor, { userId: 'alice', tag: 'a b' })).rejects.toThrow(ValidationError);
    for (let i = 0; i < 20; i++) await mp.addTag(ctx, actor, { userId: 'alice', tag: `t${i}` });
    await expect(mp.addTag(ctx, actor, { userId: 'alice', tag: 'one-more' })).rejects.toThrow(ValidationError);
  });
  it('respecte la hiérarchie et la permission', async () => {
    const { ctx } = makeCtx();
    await expect(mp.addTag(ctx, actor, { userId: 'owner', tag: 'x' })).rejects.toThrow(HierarchyError);
    const { ctx: reading } = makeCtx(reader);
    await expect(mp.addTag(reading, actor, { userId: 'alice', tag: 'x' })).rejects.toThrow(ForbiddenError);
  });
});

describe('catégorie, confiance, surveillance', () => {
  it('modifie et audite', async () => {
    const { ctx } = makeCtx();
    await mp.setMemberCategory(ctx, actor, { userId: 'alice', category: 'VIP' });
    await mp.setTrustLevel(ctx, actor, { userId: 'alice', level: 3, reason: 'fiable' });
    await mp.setWatchStatus(ctx, actor, { userId: 'alice', status: 'watch', reason: 'doute' });
    expect(await db.prisma.memberProfile.findFirstOrThrow()).toMatchObject({ category: 'VIP', trustLevel: 3, watchStatus: 'watch' });
    const w = await db.prisma.auditLog.findFirstOrThrow({ where: { action: 'member.watch' } });
    expect(w).toMatchObject({ reason: 'doute', oldValue: { watchStatus: 'none' }, newValue: { watchStatus: 'watch' } });
  });
  it('refuse un niveau de confiance hors bornes et un motif vide', async () => {
    const { ctx } = makeCtx();
    await expect(mp.setTrustLevel(ctx, actor, { userId: 'alice', level: 6, reason: 'x' })).rejects.toThrow(ValidationError);
    await expect(mp.setTrustLevel(ctx, actor, { userId: 'alice', level: 2, reason: ' ' })).rejects.toThrow(ValidationError);
  });
  it('un MODERATOR ne peut pas les modifier', async () => {
    const { ctx } = makeCtx(moderator);
    await expect(mp.setMemberCategory(ctx, actor, { userId: 'alice', category: 'x' })).rejects.toThrow(ForbiddenError);
  });
});

describe('profil enrichi', () => {
  it('un MODERATOR ne voit pas catégorie, confiance ni surveillance, mais voit ses étiquettes', async () => {
    const { ctx } = makeCtx(lead);
    await mp.setMemberCategory(ctx, actor, { userId: 'alice', category: 'VIP' });
    await mp.addTag(ctx, actor, { userId: 'alice', tag: 'vip' });
    const { ctx: modCtx } = makeCtx(moderator);
    const p = await members.getMemberProfile(modCtx, actor, 'alice');
    expect(p).toMatchObject({ category: null, trustLevel: null, watchStatus: null, tags: ['vip'] });
  });
  it('un lecteur sans member.note ne reçoit ni notes ni étiquettes', async () => {
    const { ctx } = makeCtx(reader);
    await db.prisma.memberProfile.create({ data: { guildId: 'g1', userId: 'alice', username: 'Alice', roleIds: [] } });
    const p = await members.getMemberProfile(ctx, actor, 'alice');
    expect(p).toMatchObject({ notes: null, tags: null, nicknameHistory: null, staffInterventions: null, category: null, trustLevel: null, watchStatus: null, messageCount: null });
  });
  it('la lecture des notes crée une seule entrée sensitive.read sur 5 minutes', async () => {
    const { ctx } = makeCtx(lead);
    await db.prisma.memberProfile.create({ data: { guildId: 'g1', userId: 'alice', username: 'Alice', roleIds: [] } });
    await members.getMemberProfile(ctx, actor, 'alice');
    await members.getMemberProfile(ctx, actor, 'alice');
    expect(await db.prisma.auditLog.count({ where: { action: 'sensitive.read', meta: { path: ['kind'], equals: 'notes' } } })).toBe(1);
  });
});

describe('rôles', () => {
  it('replaceRoles applique le diff avec un même correlationId', async () => {
    const { ctx, gw } = makeCtx();
    const r = await mp.replaceRoles(ctx, actor, { userId: 'alice', roleIds: ['r-low2'], reason: 'réorganisation' });
    expect(r).toEqual({ added: ['r-low2'], removed: ['r-low'] });
    expect((await gw.getMember('alice'))?.roleIds).toEqual(['r-low2']);
    const rows = await db.prisma.auditLog.findMany({ where: { action: { startsWith: 'member.role' } } });
    expect(new Set(rows.map((x) => x.correlationId)).size).toBe(1);
    expect(rows).toHaveLength(2);
  });
  it('replaceRoles refuse un rôle au-dessus de l’acteur sans rien modifier', async () => {
    const { ctx, gw } = makeCtx();
    await expect(mp.replaceRoles(ctx, actor, { userId: 'alice', roleIds: ['r-low2', 'r-high'], reason: 'x' })).rejects.toThrow(HierarchyError);
    expect((await gw.getMember('alice'))?.roleIds).toEqual(['r-low']);
    expect(await db.prisma.auditLog.count({ where: { action: { startsWith: 'member.role' } } })).toBe(0);
  });
  it('getEffectivePermissions renvoie le rôle interne et le plus haut rôle Discord', async () => {
    const { ctx } = makeCtx();
    const e = await mp.getEffectivePermissions(ctx, actor, 'alice');
    expect(e.highestDiscordRole).toMatchObject({ id: 'r-low', position: 2 });
    expect(Array.isArray(e.grants)).toBe(true);
  });
});

describe('dossiers', () => {
  it('assignCase attribue à un modérateur ayant un accès, refuse les autres', async () => {
    const { ctx } = makeCtx();
    const c = await db.prisma.modCase.create({ data: { guildId: 'g1', targetId: 'alice', openedBy: 'mod' } });
    await mp.assignCase(ctx, actor, { caseId: c.id, moderatorId: 'mod' }); // 'mod' est dans ownerIds
    expect((await db.prisma.modCase.findUniqueOrThrow({ where: { id: c.id } })).assigneeId).toBe('mod');
    await expect(mp.assignCase(ctx, actor, { caseId: c.id, moderatorId: 'alice' })).rejects.toThrow(ValidationError);
    await expect(mp.assignCase(ctx, actor, { caseId: 'nope', moderatorId: 'mod' })).rejects.toThrow(NotFoundError);
  });
});
