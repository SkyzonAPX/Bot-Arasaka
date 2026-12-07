import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { can } from '../../src/permissions';
import {
  grantAccess,
  grantsForActor,
  listAccess,
  resolveAccess,
  revokeAccess,
  setRoleMapping,
} from '../../src/services/access';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

function makeCtx(ownerIds: string[] = ['boot']): { ctx: ServiceContext; gw: FakeGateway } {
  const gw = new FakeGateway({
    ownerId: 'discord-owner',
    botId: 'bot',
    roles: [
      { id: 'r-admin', name: 'Admin', position: 10, permissions: ['Administrator'] },
      { id: 'r-mod', name: 'Mod', position: 5 },
      { id: 'r-member', name: 'Membre', position: 1 },
      { id: 'r-bot', name: 'Bot', position: 20 },
    ],
    members: [
      { id: 'bot', roleIds: ['r-bot'], isBot: true },
      { id: 'discord-owner' },
      { id: 'boot' },
      { id: 'dadmin', roleIds: ['r-admin'] },
      { id: 'dmod', roleIds: ['r-mod'] },
      { id: 'plain', roleIds: ['r-member'] },
      { id: 'staff-a' },
      { id: 'staff-b' },
    ],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: gw,
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds,
    now: () => new Date('2026-01-01T00:00:00Z'),
    grantsFor: (actor) => grantsForActor(ctx, actor),
  };
  return { ctx, gw };
}

const as = (id: string): Actor => ({ source: 'dashboard', discordUserId: id });

describe('resolveAccess', () => {
  it('refuse un membre sans accès', async () => {
    const { ctx } = makeCtx();
    expect(await resolveAccess(ctx, 'plain')).toMatchObject({ allowed: false, role: null });
  });

  it('refuse un utilisateur absent du serveur', async () => {
    const { ctx } = makeCtx();
    await db.prisma.dashboardAccess.create({ data: { guildId: 'g1', userId: 'ghost', roleName: 'ADMIN', grant: [], deny: [] } });
    expect((await resolveAccess(ctx, 'ghost')).allowed).toBe(false);
  });

  it('donne Super Administrateur aux OWNER_DISCORD_IDS', async () => {
    const { ctx } = makeCtx();
    expect((await resolveAccess(ctx, 'boot')).role).toBe('SUPER_ADMIN');
  });

  it('donne Administrateur au propriétaire Discord et aux administrateurs Discord', async () => {
    const { ctx } = makeCtx();
    expect((await resolveAccess(ctx, 'discord-owner')).role).toBe('ADMIN');
    expect((await resolveAccess(ctx, 'dadmin')).role).toBe('ADMIN');
  });

  it('applique le mapping rôle Discord → rôle interne', async () => {
    const { ctx } = makeCtx();
    await db.prisma.discordRoleMapping.create({ data: { guildId: 'g1', discordRoleId: 'r-mod', roleName: 'MODERATOR' } });
    const access = await resolveAccess(ctx, 'dmod');
    expect(access.role).toBe('MODERATOR');
    expect(can(access.grants, 'member.warn')).toBe(true);
    expect(can(access.grants, 'member.ban')).toBe(false);
  });

  it('l’entrée explicite l’emporte et applique ses surcharges', async () => {
    const { ctx } = makeCtx();
    await db.prisma.dashboardAccess.create({
      data: { guildId: 'g1', userId: 'dadmin', roleName: 'SUPPORT', grant: ['member.warn'], deny: ['member.dm'] },
    });
    const access = await resolveAccess(ctx, 'dadmin');
    expect(access.role).toBe('SUPPORT');
    expect(can(access.grants, 'member.warn')).toBe(true);
    expect(can(access.grants, 'member.dm')).toBe(false);
  });

  it('les acteurs système et automod ont tous les droits', async () => {
    const { ctx } = makeCtx();
    const grants = await grantsForActor(ctx, { source: 'automod', discordUserId: 'automod' });
    expect(can(grants, 'member.ban')).toBe(true);
  });
});

describe('gestion des accès', () => {
  it('refuse à un Modérateur de donner un accès', async () => {
    const { ctx } = makeCtx();
    await grantAccess(ctx, as('boot'), { userId: 'dmod', role: 'MODERATOR' });
    await expect(grantAccess(ctx, as('dmod'), { userId: 'plain', role: 'READER' })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.prisma.dashboardAccess.count({ where: { userId: 'plain' } })).toBe(0);
  });

  it('refuse à un Administrateur de créer un Super Administrateur', async () => {
    const { ctx } = makeCtx();
    await expect(grantAccess(ctx, as('dadmin'), { userId: 'plain', role: 'SUPER_ADMIN' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuse à un Administrateur de donner un rôle de rang égal', async () => {
    const { ctx } = makeCtx();
    await expect(grantAccess(ctx, as('dadmin'), { userId: 'plain', role: 'ADMIN' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuse une surcharge qui dépasse les droits de l’acteur (escalade)', async () => {
    const { ctx } = makeCtx();
    await db.prisma.dashboardAccess.create({ data: { guildId: 'g1', userId: 'staff-a', roleName: 'MOD_LEAD', grant: [], deny: ['access.manage'] } });
    await db.prisma.dashboardAccess.update({ where: { guildId_userId: { guildId: 'g1', userId: 'staff-a' } }, data: { grant: ['access.manage'] } });
    await expect(
      grantAccess(ctx, as('staff-a'), { userId: 'plain', role: 'READER', overrides: { grant: ['config.write'], deny: [] } }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('permet à un Administrateur de donner un rôle inférieur, avec audit', async () => {
    const { ctx } = makeCtx();
    await grantAccess(ctx, as('dadmin'), { userId: 'plain', role: 'MOD_LEAD' });
    expect((await resolveAccess(ctx, 'plain')).role).toBe('MOD_LEAD');
    const log = await db.prisma.auditLog.findFirstOrThrow({ where: { action: 'access.grant' } });
    expect(log.targetId).toBe('plain');
  });

  it('refuse de retirer le dernier Super Administrateur', async () => {
    const { ctx } = makeCtx([]);
    await db.prisma.dashboardAccess.create({ data: { guildId: 'g1', userId: 'staff-a', roleName: 'SUPER_ADMIN', grant: [], deny: [] } });
    await expect(revokeAccess(ctx, as('staff-a'), 'staff-a')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('autorise le retrait d’un Super Administrateur s’il en reste un autre', async () => {
    const { ctx } = makeCtx([]);
    await db.prisma.dashboardAccess.createMany({
      data: [
        { guildId: 'g1', userId: 'staff-a', roleName: 'SUPER_ADMIN', grant: [], deny: [] },
        { guildId: 'g1', userId: 'staff-b', roleName: 'SUPER_ADMIN', grant: [], deny: [] },
      ],
    });
    await revokeAccess(ctx, as('staff-a'), 'staff-b');
    expect(await db.prisma.dashboardAccess.count({ where: { userId: 'staff-b' } })).toBe(0);
  });

  it('refuse à un Administrateur de retirer un Super Administrateur', async () => {
    const { ctx } = makeCtx();
    await db.prisma.dashboardAccess.create({ data: { guildId: 'g1', userId: 'staff-a', roleName: 'SUPER_ADMIN', grant: [], deny: [] } });
    await expect(revokeAccess(ctx, as('dadmin'), 'staff-a')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('gère le mapping de rôles avec les mêmes garde-fous', async () => {
    const { ctx } = makeCtx();
    await setRoleMapping(ctx, as('dadmin'), { discordRoleId: 'r-mod', role: 'MODERATOR' });
    expect((await listAccess(ctx, as('dadmin'))).mappings).toHaveLength(1);
    await expect(setRoleMapping(ctx, as('dadmin'), { discordRoleId: 'r-mod', role: 'SUPER_ADMIN' })).rejects.toBeInstanceOf(ForbiddenError);
    await setRoleMapping(ctx, as('dadmin'), { discordRoleId: 'r-mod', role: null });
    expect((await listAccess(ctx, as('dadmin'))).mappings).toHaveLength(0);
  });

  it('listAccess exige access.manage', async () => {
    const { ctx } = makeCtx();
    await db.prisma.discordRoleMapping.create({ data: { guildId: 'g1', discordRoleId: 'r-mod', roleName: 'MODERATOR' } });
    await expect(listAccess(ctx, as('dmod'))).rejects.toBeInstanceOf(ForbiddenError);
  });
});
