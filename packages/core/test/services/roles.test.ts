import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, HierarchyError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS } from '../../src/permissions';
import { updateConfig } from '../../src/services/config';
import { addRole } from '../../src/services/moderation';
import * as roles from '../../src/services/roles';
import { JobRegistry, runDueJobs } from '../../src/services/scheduler';
import { registerSanctionJobs } from '../../src/services/sanctions';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
const clock = { now: new Date('2026-03-01T12:00:00Z') };
beforeEach(async () => {
  await db.reset();
  clock.now = new Date('2026-03-01T12:00:00Z');
});

const mod: Actor = { source: 'dashboard', discordUserId: 'mod' };
const boss: Actor = { source: 'dashboard', discordUserId: 'boss' };

function makeCtx() {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [
      { id: '10001', name: 'Bot', position: 50 },
      { id: '10002', name: 'Mod', position: 20 },
      { id: '10003', name: 'Haut', position: 60 },
      { id: '10004', name: 'Membre', position: 1 },
      { id: '10005', name: 'Vérifié', position: 2 },
      { id: '10006', name: 'Admin', position: 3, permissions: ['Administrator'] },
    ],
    members: [
      { id: 'owner' },
      { id: 'bot', roleIds: ['10001'], isBot: true },
      { id: 'mod', roleIds: ['10002'] },
      { id: 'newbie', roleIds: [], accountCreatedAt: new Date('2025-01-01') },
      { id: 'fresh', roleIds: [], accountCreatedAt: new Date('2026-02-28') },
    ],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: gw,
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: ['boss'],
    now: () => new Date(clock.now),
    grantsFor: () => Promise.resolve(new Set(ALL_PERMISSIONS)),
  };
  return { ctx, gw };
}

describe('création et édition de rôles', () => {
  it('Administrator par un non-Super-Admin → refus ; par un Super Admin → OK', async () => {
    const { ctx, gw } = makeCtx();
    await expect(roles.createRole(ctx, mod, { name: 'Piège', permissions: ['Administrator'] })).rejects.toBeInstanceOf(ForbiddenError);
    expect(gw.callsTo('createRole')).toHaveLength(0);
    const created = await roles.createRole(ctx, boss, { name: 'Direction', permissions: ['Administrator'] });
    expect(created.name).toBe('Direction');
    expect(await db.prisma.auditLog.count({ where: { action: 'role.create' } })).toBe(1);
  });

  it('édition d’un rôle au-dessus du bot → HierarchyError', async () => {
    const { ctx, gw } = makeCtx();
    await expect(roles.editRole(ctx, boss, '10003', { name: 'x' })).rejects.toBeInstanceOf(HierarchyError);
    expect(gw.callsTo('editRole')).toHaveLength(0);
  });

  it('un modérateur ne peut pas ajouter une permission dangereuse à un rôle existant', async () => {
    const { ctx } = makeCtx();
    await expect(roles.editRole(ctx, mod, '10004', { permissions: ['BanMembers'] })).rejects.toBeInstanceOf(ForbiddenError);
    await roles.editRole(ctx, mod, '10004', { name: 'Membres', color: 0xff0000 });
  });

  it('la liste signale les rôles dangereux et compte les membres', async () => {
    const { ctx } = makeCtx();
    const list = await roles.listRoles(ctx, mod);
    expect(list.find((r) => r.id === '10006')?.dangerous).toEqual(['Administrator']);
    expect(list[0]?.position).toBeGreaterThanOrEqual(list[list.length - 1]?.position ?? 0);
  });

  it('détecte les permissions dangereuses attendues', async () => {
    const { dangerousPermissions } = await import('../../src/permissions');
    expect(dangerousPermissions(['Administrator', 'ManageGuild', 'ManageRoles', 'BanMembers', 'MentionEveryone', 'SendMessages'])).toEqual([
      'Administrator', 'ManageGuild', 'ManageRoles', 'BanMembers', 'MentionEveryone',
    ]);
  });
});

describe('rôles d’arrivée', () => {
  it('attribue les rôles configurés ; ignore les rôles dangereux', async () => {
    const { ctx, gw } = makeCtx();
    await updateConfig(ctx, boss, 'roles', { joinRoleIds: ['10004', '10006'] });
    expect(await roles.applyJoinRoles(ctx, 'newbie')).toEqual(['10004']);
    expect(gw.callsTo('addRole')).toHaveLength(1);
  });

  it('rôle conditionnel selon l’ancienneté du compte', async () => {
    const { ctx } = makeCtx();
    await updateConfig(ctx, boss, 'roles', { conditionalRoles: [{ roleId: '10005', minAccountAgeDays: 30 }] });
    expect(await roles.applyJoinRoles(ctx, 'fresh')).toEqual([]);
    expect(await roles.applyJoinRoles(ctx, 'newbie')).toEqual(['10005']);
  });

  it('retrait après délai planifié, exécuté à l’échéance, sans erreur si déjà retiré', async () => {
    const { ctx, gw } = makeCtx();
    const registry = new JobRegistry();
    roles.registerRoleJobs(registry);
    await updateConfig(ctx, boss, 'roles', { joinRoleIds: ['10004'], joinRoleRemoveAfterMs: 3_600_000 });
    await roles.applyJoinRoles(ctx, 'newbie');
    await runDueJobs(ctx, registry);
    expect(gw.callsTo('removeRole')).toHaveLength(0);
    clock.now = new Date(clock.now.getTime() + 3_700_000);
    await runDueJobs(ctx, registry);
    expect(gw.callsTo('removeRole')).toHaveLength(1);
    // déjà retiré à la main : un second passage ne casse rien
    await roles.removeRoleAfterDelay(ctx, 'newbie', '10004');
    expect(gw.callsTo('removeRole')).toHaveLength(1);
  });
});

describe('rôles temporaires', () => {
  it('retiré à l’échéance, y compris rattrapé après un arrêt prolongé', async () => {
    const { ctx, gw } = makeCtx();
    const registry = new JobRegistry();
    registerSanctionJobs(registry);
    await addRole(ctx, mod, { targetId: 'newbie', roleId: '10004', durationMs: 3_600_000 });
    await runDueJobs(ctx, registry);
    expect(gw.callsTo('removeRole')).toHaveLength(0);
    clock.now = new Date(clock.now.getTime() + 7 * 86_400_000); // le serveur était arrêté une semaine
    await runDueJobs(ctx, registry);
    expect(gw.callsTo('removeRole')).toHaveLength(1);
    expect((await db.prisma.sanction.findFirstOrThrow({ where: { type: 'ROLE' } })).status).toBe('EXPIRED');
  });

  it('rôle déjà retiré à la main : l’expiration ne lève pas d’erreur', async () => {
    const { ctx, gw } = makeCtx();
    const registry = new JobRegistry();
    registerSanctionJobs(registry);
    await addRole(ctx, mod, { targetId: 'newbie', roleId: '10004', durationMs: 60_000 });
    await gw.removeRole('newbie', '10004');
    clock.now = new Date(clock.now.getTime() + 120_000);
    await runDueJobs(ctx, registry);
    expect((await db.prisma.scheduledJob.findFirstOrThrow()).status).not.toBe('failed');
  });
});
