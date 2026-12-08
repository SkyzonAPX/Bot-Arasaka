import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, HierarchyError, NotFoundError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as ch from '../../src/services/channelManagement';
import { updateConfig } from '../../src/services/config';
import * as roles from '../../src/services/roles';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());
const boss: Actor = { source: 'dashboard', discordUserId: 'boss' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'owner', botId: 'bot', guildId: '99999',
    roles: [
      { id: '10001', name: 'Bot', position: 50 },
      { id: '10002', name: 'Mod', position: 20 },
      { id: '10003', name: 'Haut', position: 60 },
      { id: '10004', name: 'Membre', position: 1 },
      { id: '10005', name: 'Intégration', position: 2, managed: true },
    ],
    members: [{ id: 'owner' }, { id: 'bot', roleIds: ['10001'], isBot: true }],
    channels: [
      { id: '20001', name: 'Texte', type: 'category' },
      { id: '20002', name: 'general', type: 'text', parentId: '20001' },
      { id: '20003', name: 'logs', type: 'text' },
    ],
  });
  const ctx: ServiceContext = { prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: ['boss'], now: () => new Date('2026-03-01T12:00:00Z'), grantsFor: () => Promise.resolve(new Set(grants)) };
  return { ctx, gw };
}

describe('rôles : suppression, copie, déplacement', () => {
  it('supprime un rôle libre et trace l’action', async () => {
    const { ctx, gw } = makeCtx();
    await roles.deleteRole(ctx, boss, '10004');
    expect((await gw.listRoles()).some((r) => r.id === '10004')).toBe(false);
    expect(await db.prisma.auditLog.count({ where: { action: 'role.delete', targetId: '10004' } })).toBe(1);
  });

  it('refuse un rôle géré, trop haut, inconnu, sans droit, ou encore utilisé', async () => {
    const { ctx } = makeCtx();
    await expect(roles.deleteRole(ctx, boss, '10005')).rejects.toBeInstanceOf(ValidationError);
    await expect(roles.deleteRole(ctx, boss, '10003')).rejects.toBeInstanceOf(HierarchyError);
    await expect(roles.deleteRole(ctx, boss, 'absent')).rejects.toBeInstanceOf(NotFoundError);
    await expect(roles.deleteRole(makeCtx(['log.read']).ctx, boss, '10004')).rejects.toBeInstanceOf(ForbiddenError);
    await updateConfig(ctx, boss, 'roles', { joinRoleIds: ['10004'] });
    await expect(roles.deleteRole(ctx, boss, '10004')).rejects.toThrow(/encore utilisé/);
  });

  it('copie un rôle avec ses réglages', async () => {
    const { ctx, gw } = makeCtx();
    const copy = await roles.duplicateRole(ctx, boss, '10002');
    expect(copy.name).toBe('Mod (copie)');
    expect((await gw.listRoles()).filter((r) => r.name.startsWith('Mod')).length).toBe(2);
  });

  it('déplace un rôle sans dépasser le bot', async () => {
    const { ctx } = makeCtx();
    expect((await roles.moveRole(ctx, boss, '10004', 10)).position).toBe(10);
    await expect(roles.moveRole(ctx, boss, '10004', 55)).rejects.toBeInstanceOf(HierarchyError);
  });

  it('refuse une permission inconnue à la création', async () => {
    const { ctx } = makeCtx();
    await expect(roles.createRole(ctx, boss, { name: 'x', permissions: ['Nimporte'] })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('salons : création, édition, suppression, permissions', () => {
  it('crée et modifie un salon, dans une catégorie seulement', async () => {
    const { ctx } = makeCtx();
    const c = await ch.createChannel(ctx, boss, { name: 'annonces', type: 'announcement', parentId: '20001' });
    expect(c.parentId).toBe('20001');
    await expect(ch.createChannel(ctx, boss, { name: 'x', type: 'text', parentId: '20002' })).rejects.toBeInstanceOf(ValidationError);
    const e = await ch.editChannel(ctx, boss, '20002', { name: 'discussion', topic: 'Bienvenue', slowmodeSeconds: 5, parentId: null });
    expect(e).toMatchObject({ name: 'discussion', topic: 'Bienvenue', slowmodeSeconds: 5 });
    expect(e.parentId).toBeUndefined();
    await expect(ch.editChannel(ctx, boss, 'absent', { name: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuse de supprimer une catégorie non vide ou un salon utilisé par le bot, puis supprime', async () => {
    const { ctx, gw } = makeCtx();
    await expect(ch.deleteChannel(ctx, boss, '20001')).rejects.toThrow(/contient encore/);
    await updateConfig(ctx, boss, 'messages', { welcome: { enabled: true, channelId: '20002', message: 'x', asEmbed: false } });
    await expect(ch.deleteChannel(ctx, boss, '20002')).rejects.toThrow(/utilisé par le bot/);
    await ch.deleteChannel(ctx, boss, '20003');
    expect(gw.deletedChannels.has('20003')).toBe(true);
    await expect(ch.deleteChannel(makeCtx(['log.read']).ctx, boss, '20003')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('règle et réinitialise les permissions d’un rôle sur un salon, avec garde-fous', async () => {
    const { ctx } = makeCtx();
    await ch.setChannelPermissions(ctx, boss, '20002', '10004', { allow: ['ViewChannel'], deny: ['SendMessages'] });
    expect(await ch.getChannelPermissions(ctx, boss, '20002')).toEqual([{ id: '10004', kind: 'role', allow: ['ViewChannel'], deny: ['SendMessages'] }]);
    await expect(ch.setChannelPermissions(ctx, boss, '20002', '10004', { allow: ['ManageChannels'], deny: [] })).rejects.toBeInstanceOf(ValidationError);
    await expect(ch.setChannelPermissions(ctx, boss, '20002', '10004', { allow: ['ViewChannel'], deny: ['ViewChannel'] })).rejects.toBeInstanceOf(ValidationError);
    await ch.resetChannelPermissions(ctx, boss, '20002', '10004');
    expect(await ch.getChannelPermissions(ctx, boss, '20002')).toEqual([]);
  });

  it('expose l’identifiant de @everyone avec la liste des salons', async () => {
    const { ctx } = makeCtx();
    const r = await ch.listChannelsDetailed(ctx, boss);
    expect(r.everyoneRoleId).toBe('99999');
    expect(r.channels).toHaveLength(3);
  });
});
