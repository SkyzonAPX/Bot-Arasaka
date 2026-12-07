import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, NotFoundError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as members from '../../src/services/members';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'mod' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [
      { id: 'r-bot', name: 'Bot', position: 50 },
      { id: 'r-mod', name: 'Mod', position: 20 },
      { id: 'r-member', name: 'Membre', position: 1 },
    ],
    members: [
      { id: 'owner', joinedAt: new Date('2020-01-01') },
      { id: 'bot', roleIds: ['r-bot'], isBot: true, joinedAt: new Date('2020-02-01') },
      { id: 'mod', roleIds: ['r-mod'], joinedAt: new Date('2020-03-01') },
      { id: 'alice', username: 'Alice', roleIds: ['r-member'], joinedAt: new Date('2024-01-01') },
      { id: 'bob', username: 'Bobby', roleIds: [], joinedAt: new Date('2025-06-01') },
    ],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: gw,
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date('2026-03-01T12:00:00Z'),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}

describe('liste des membres', () => {
  it('recherche par nom et par identifiant, tri par arrivée, filtre par rôle', async () => {
    const { ctx } = makeCtx();
    await members.syncAllMembers(ctx);
    expect((await members.listMembers(ctx, actor, { query: 'ali' })).items.map((m) => m.userId)).toEqual(['alice']);
    expect((await members.listMembers(ctx, actor, { query: 'bob' })).items.map((m) => m.userId)).toEqual(['bob']);
    const desc = await members.listMembers(ctx, actor, { sort: 'joined_desc' });
    expect(desc.items.map((m) => m.userId).slice(0, 2)).toEqual(['bob', 'alice']);
    const asc = await members.listMembers(ctx, actor, { sort: 'joined_asc' });
    expect(asc.items[0]?.userId).toBe('owner');
    expect((await members.listMembers(ctx, actor, { roleId: 'r-member' })).items.map((m) => m.userId)).toEqual(['alice']);
  });

  it('exige member.view et distingue présents et partis', async () => {
    await expect(members.listMembers(makeCtx([]).ctx, actor)).rejects.toBeInstanceOf(ForbiddenError);
    const { ctx } = makeCtx();
    await members.syncAllMembers(ctx);
    await members.recordMemberLeave(ctx, 'alice', 'Alice');
    expect((await members.listMembers(ctx, actor, { status: 'left' })).items.map((m) => m.userId)).toEqual(['alice']);
    expect((await members.listMembers(ctx, actor, { status: 'present' })).items.map((m) => m.userId)).not.toContain('alice');
  });
});

describe('profil et notes', () => {
  it('les notes et sanctions ne sont visibles qu’avec les permissions dédiées', async () => {
    const { ctx } = makeCtx();
    await members.addNote(ctx, actor, { targetId: 'alice', content: 'Surveillée' });
    expect((await members.getMemberProfile(ctx, actor, 'alice')).notes).toHaveLength(1);
    const profile = await members.getMemberProfile(makeCtx(['member.view']).ctx, actor, 'alice');
    expect(profile.notes).toBeNull();
    expect(profile.sanctions).toBeNull();
  });

  it('refuse une note vide ou trop longue, et la suppression par un tiers', async () => {
    const { ctx } = makeCtx(['member.view', 'member.note']);
    await expect(members.addNote(ctx, actor, { targetId: 'alice', content: '  ' })).rejects.toBeInstanceOf(ValidationError);
    await expect(members.addNote(ctx, actor, { targetId: 'alice', content: 'x'.repeat(2001) })).rejects.toBeInstanceOf(ValidationError);
    const note = await members.addNote(ctx, actor, { targetId: 'alice', content: 'ok' });
    await expect(members.deleteNote(ctx, { source: 'dashboard', discordUserId: 'other' }, note.id)).rejects.toBeInstanceOf(ForbiddenError);
    await members.deleteNote(ctx, actor, note.id);
    expect(await db.prisma.staffNote.count()).toBe(0);
  });

  it('membre inconnu → introuvable', async () => {
    await expect(members.getMemberProfile(makeCtx().ctx, actor, 'ghost')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('un profil effacé n’est pas recréé par la synchronisation', async () => {
    const { ctx } = makeCtx();
    await members.syncAllMembers(ctx);
    const key = { guildId_userId: { guildId: 'g1', userId: 'alice' } };
    await db.prisma.memberProfile.update({ where: key, data: { erasedAt: new Date(), username: 'effacé' } });
    await members.syncAllMembers(ctx);
    expect((await db.prisma.memberProfile.findUniqueOrThrow({ where: key })).username).toBe('effacé');
  });
});

describe('instantanés', () => {
  it('enregistre l’effectif', async () => {
    const { ctx } = makeCtx();
    await members.syncAllMembers(ctx);
    await members.takeMemberSnapshot(ctx);
    expect((await db.prisma.memberSnapshot.findFirstOrThrow()).memberCount).toBe(5);
  });
});
