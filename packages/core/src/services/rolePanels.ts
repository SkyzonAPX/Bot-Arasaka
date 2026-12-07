import type { Prisma, RolePanel } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { dangerousPermissions } from '../permissions/dangerous';
import type { GatewayRole } from '../ports/discordGateway';
import { audit, requirePermission } from './audit';

export interface PanelRole {
  roleId: string;
  label: string;
}

export const panelButtonId = (panelId: string, roleId: string) => `rolepanel:${panelId}:${roleId}`;
export const panelMenuId = (panelId: string) => `rolepanel:${panelId}`;

/** Un rôle ne peut être proposé en libre-service que s'il est inoffensif et attribuable par le bot. */
const EXTRA_SENSITIVE = ['ManageMessages', 'ManageNicknames', 'MoveMembers', 'MuteMembers', 'DeafenMembers', 'ManageThreads', 'ManageEvents', 'ViewAuditLog', 'ManageGuildExpressions'];

async function assertAssignable(ctx: ServiceContext, role: GatewayRole | undefined, roleId: string): Promise<GatewayRole> {
  if (!role) throw new ValidationError(`Le rôle ${roleId} n’existe pas sur le serveur.`);
  if (role.managed) throw new ValidationError(`Le rôle « ${role.name} » est géré par une intégration et ne peut pas être attribué.`);
  const danger = [...dangerousPermissions(role.permissions), ...role.permissions.filter((p) => EXTRA_SENSITIVE.includes(p))];
  if (danger.length > 0) throw new ValidationError(`Le rôle « ${role.name} » possède des permissions dangereuses (${danger.join(', ')}) : il ne peut pas être proposé en libre-service.`);
  const bot = await ctx.gateway.getBotMember();
  if (role.position >= bot.highestRolePosition) throw new ValidationError(`Le rôle « ${role.name} » est au-dessus du rôle du bot.`);
  return role;
}

export async function createRolePanel(
  ctx: ServiceContext, actor: Actor,
  input: { channelId: string; mode: 'buttons' | 'menu'; title?: string | undefined; roles: PanelRole[] },
): Promise<RolePanel> {
  await requirePermission(ctx, actor, 'role.manage', { targetId: input.channelId });
  if (input.mode !== 'buttons' && input.mode !== 'menu') throw new ValidationError('Mode de panneau inconnu.');
  if (input.roles.length < 1 || input.roles.length > 25) throw new ValidationError('Un panneau propose de 1 à 25 rôles.');
  const unique = new Set(input.roles.map((r) => r.roleId));
  if (unique.size !== input.roles.length) throw new ValidationError('Un rôle ne peut apparaître qu’une fois.');
  const title = (input.title?.trim() || 'Choisissez vos rôles').slice(0, 100);
  const known = new Map((await ctx.gateway.listRoles()).map((r) => [r.id, r]));
  const roles: PanelRole[] = [];
  const me = await ctx.gateway.getMember(actor.discordUserId);
  for (const r of input.roles) {
    const role = await assertAssignable(ctx, known.get(r.roleId), r.roleId);
    if (me && !me.isOwner && role.position >= me.highestRolePosition) {
      throw new ValidationError(`Le rôle « ${role.name} » est au-dessus (ou égal) à votre rôle le plus haut.`);
    }
    const label = (r.label.trim() || role.name).slice(0, 80);
    roles.push({ roleId: r.roleId, label });
  }

  const panel = await ctx.prisma.rolePanel.create({
    data: { guildId: ctx.guildId, channelId: input.channelId, title, mode: input.mode, roles: roles as unknown as Prisma.InputJsonArray, createdBy: actor.discordUserId },
  });
  try {
    const rows: unknown[] = [];
    if (input.mode === 'buttons') {
      for (let i = 0; i < roles.length; i += 5) {
        rows.push({ type: 1, components: roles.slice(i, i + 5).map((r) => ({ type: 2, style: 2, label: r.label, custom_id: panelButtonId(panel.id, r.roleId) })) });
      }
    } else {
      rows.push({
        type: 1,
        components: [{ type: 3, custom_id: panelMenuId(panel.id), placeholder: 'Sélectionnez vos rôles', min_values: 0, max_values: roles.length, options: roles.map((r) => ({ label: r.label, value: r.roleId })) }],
      });
    }
    const sent = await ctx.gateway.sendMessage(input.channelId, { embeds: [{ title, description: 'Cliquez pour obtenir ou retirer un rôle.', color: 0xc8102e }], components: rows });
    const updated = await ctx.prisma.rolePanel.update({ where: { id: panel.id }, data: { messageId: sent.id } });
    await audit(ctx, { actor, action: 'rolepanel.create', targetId: input.channelId, after: { id: panel.id, roles: roles.map((r) => r.roleId) } });
    return updated;
  } catch (error) {
    await ctx.prisma.rolePanel.delete({ where: { id: panel.id } });
    throw error;
  }
}

export async function listRolePanels(ctx: ServiceContext, actor: Actor): Promise<RolePanel[]> {
  await requirePermission(ctx, actor, 'role.manage');
  return ctx.prisma.rolePanel.findMany({ where: { guildId: ctx.guildId }, orderBy: { createdAt: 'desc' } });
}

export async function deleteRolePanel(ctx: ServiceContext, actor: Actor, id: string): Promise<void> {
  await requirePermission(ctx, actor, 'role.manage');
  const panel = await ctx.prisma.rolePanel.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!panel) throw new NotFoundError('Panneau introuvable.');
  if (panel.messageId) await ctx.gateway.deleteMessage(panel.channelId, panel.messageId, 'Panneau de rôles supprimé').catch(() => false);
  await ctx.prisma.rolePanel.delete({ where: { id } });
  await audit(ctx, { actor, action: 'rolepanel.delete', targetId: panel.channelId, meta: { id } });
}

async function loadPanel(ctx: ServiceContext, panelId: string): Promise<{ panel: RolePanel; roles: PanelRole[] }> {
  const panel = await ctx.prisma.rolePanel.findFirst({ where: { id: panelId, guildId: ctx.guildId } });
  if (!panel) throw new ValidationError('Ce panneau n’existe plus.');
  return { panel, roles: panel.roles as unknown as PanelRole[] };
}

async function checkedRole(ctx: ServiceContext, roles: PanelRole[], roleId: string): Promise<GatewayRole> {
  if (!roles.some((r) => r.roleId === roleId)) throw new ValidationError('Ce rôle ne fait plus partie du panneau.');
  const role = (await ctx.gateway.listRoles()).find((r) => r.id === roleId);
  if (!role) throw new ValidationError('Ce rôle n’existe plus sur le serveur : contactez le staff.');
  return assertAssignable(ctx, role, roleId);
}

/** Bascule un rôle de panneau pour un membre (action en libre-service, sans permission de staff). */
export async function toggleRole(ctx: ServiceContext, userId: string, panelId: string, roleId: string): Promise<{ added: boolean; message: string }> {
  const { roles } = await loadPanel(ctx, panelId);
  const role = await checkedRole(ctx, roles, roleId);
  const member = await ctx.gateway.getMember(userId);
  if (!member) throw new NotFoundError('Membre introuvable sur le serveur.');
  const has = member.roleIds.includes(roleId);
  const actor: Actor = { source: 'discord', discordUserId: userId };
  if (has) await ctx.gateway.removeRole(userId, roleId, 'Panneau de rôles');
  else await ctx.gateway.addRole(userId, roleId, 'Panneau de rôles');
  await audit(ctx, { actor, action: has ? 'rolepanel.remove' : 'rolepanel.add', targetId: userId, meta: { panelId, roleId } });
  return { added: !has, message: has ? `Rôle « ${role.name} » retiré.` : `Rôle « ${role.name} » attribué.` };
}

/** Menu déroulant : la sélection devient l'état exact des rôles du panneau pour ce membre. */
export async function setPanelSelection(ctx: ServiceContext, userId: string, panelId: string, selected: string[]): Promise<{ message: string }> {
  const { roles } = await loadPanel(ctx, panelId);
  const member = await ctx.gateway.getMember(userId);
  if (!member) throw new NotFoundError('Membre introuvable sur le serveur.');
  const known = new Map((await ctx.gateway.listRoles()).map((r) => [r.id, r]));
  const actor: Actor = { source: 'discord', discordUserId: userId };
  let changed = 0;
  for (const { roleId } of roles) {
    const want = selected.includes(roleId);
    const has = member.roleIds.includes(roleId);
    if (want === has) continue;
    if (want) {
      await checkedRole(ctx, roles, roleId);
      await ctx.gateway.addRole(userId, roleId, 'Panneau de rôles');
    } else if (known.has(roleId)) {
      await ctx.gateway.removeRole(userId, roleId, 'Panneau de rôles');
    }
    changed++;
  }
  if (changed > 0) await audit(ctx, { actor, action: 'rolepanel.select', targetId: userId, meta: { panelId, selected } });
  return { message: changed > 0 ? 'Vos rôles ont été mis à jour.' : 'Aucun changement.' };
}
