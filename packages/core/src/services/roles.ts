import type { RoleInput } from '../ports/discordGateway';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ForbiddenError, HierarchyError, NotFoundError, ValidationError } from '../errors';
import { ROLE_PERMISSION_KEYS } from '@arasaka/shared';
import { dangerousPermissions } from '../permissions';
import { audit, requirePermission } from './audit';
import { resolveAccess } from './access';
import { loadModuleConfig } from './config';
import { schedule, type JobRegistry } from './scheduler';

export interface RoleView {
  id: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
  hoist: boolean;
  mentionable: boolean;
  permissions: string[];
  dangerous: string[];
  memberCount: number;
}

export async function listRoles(ctx: ServiceContext, actor: Actor): Promise<RoleView[]> {
  await requirePermission(ctx, actor, 'role.manage');
  const [roles, profiles] = await Promise.all([
    ctx.gateway.listRoles(),
    ctx.prisma.memberProfile.findMany({ where: { guildId: ctx.guildId, leftAt: null, erasedAt: null }, select: { roleIds: true } }),
  ]);
  const counts = new Map<string, number>();
  for (const p of profiles) for (const r of p.roleIds) counts.set(r, (counts.get(r) ?? 0) + 1);
  return roles
    .sort((a, b) => b.position - a.position)
    .map((r) => ({
      id: r.id, name: r.name, color: r.color, position: r.position, managed: r.managed, hoist: r.hoist, mentionable: r.mentionable,
      permissions: r.permissions, dangerous: dangerousPermissions(r.permissions), memberCount: r.memberCount ?? counts.get(r.id) ?? 0,
    }));
}

/** Seuls les Super Administrateurs (et propriétaires d'amorçage) peuvent donner des permissions dangereuses à un rôle. */
async function assertMayGrantDangerous(ctx: ServiceContext, actor: Actor, permissions: readonly string[] | undefined): Promise<void> {
  if (!permissions || dangerousPermissions(permissions).length === 0) return;
  if (actor.source === 'system') return;
  const access = await resolveAccess(ctx, actor.discordUserId);
  if (access.role !== 'SUPER_ADMIN') {
    throw new ForbiddenError(`Seul un Super Administrateur peut accorder : ${dangerousPermissions(permissions).join(', ')}.`);
  }
}

async function assertBelowBot(ctx: ServiceContext, actor: Actor, position: number): Promise<void> {
  const bot = await ctx.gateway.getBotMember();
  if (position >= bot.highestRolePosition) throw new HierarchyError('Ce rôle est au-dessus (ou égal) au rôle le plus haut du bot.');
  if (actor.source === 'dashboard' || actor.source === 'discord') {
    const me = await ctx.gateway.getMember(actor.discordUserId);
    if (me && !me.isOwner && position >= me.highestRolePosition) {
      throw new HierarchyError('Ce rôle est au-dessus (ou égal) à votre rôle le plus haut.');
    }
  }
}

function validateRoleInput(input: RoleInput): void {
  const unknown = (input.permissions ?? []).filter((p) => !ROLE_PERMISSION_KEYS.includes(p));
  if (unknown.length > 0) throw new ValidationError(`Permission inconnue : ${unknown.join(', ')}.`);
  if (input.name !== undefined && (input.name.trim().length < 1 || input.name.length > 100)) throw new ValidationError('Nom de rôle invalide (1 à 100 caractères).');
  if (input.color !== undefined && (!Number.isInteger(input.color) || input.color < 0 || input.color > 0xffffff)) throw new ValidationError('Couleur invalide.');
}

export async function createRole(ctx: ServiceContext, actor: Actor, input: RoleInput & { name: string }) {
  await requirePermission(ctx, actor, 'role.manage');
  validateRoleInput(input);
  await assertMayGrantDangerous(ctx, actor, input.permissions);
  const created = await ctx.gateway.createRole(input, `Créé par ${actor.discordUserId}`);
  // Un nouveau rôle est créé sous le bot : on vérifie qu'il l'est bien par rapport à l'acteur.
  await audit(ctx, { actor, action: 'role.create', targetId: created.id, after: { name: created.name, permissions: created.permissions } });
  return created;
}

export async function editRole(ctx: ServiceContext, actor: Actor, roleId: string, input: RoleInput) {
  await requirePermission(ctx, actor, 'role.manage', { targetId: roleId });
  validateRoleInput(input);
  const role = (await ctx.gateway.listRoles()).find((r) => r.id === roleId);
  if (!role) throw new NotFoundError('Rôle introuvable.');
  if (role.managed) throw new ValidationError('Ce rôle est géré par une intégration.');
  await assertBelowBot(ctx, actor, role.position);
  const added = (input.permissions ?? []).filter((p) => !role.permissions.includes(p));
  await assertMayGrantDangerous(ctx, actor, added);
  const updated = await ctx.gateway.editRole(roleId, input, `Modifié par ${actor.discordUserId}`);
  await audit(ctx, {
    actor, action: 'role.edit', targetId: roleId,
    before: { name: role.name, permissions: role.permissions, color: role.color },
    after: { name: updated.name, permissions: updated.permissions, color: updated.color },
  });
  return updated;
}

/** Rôles référencés ailleurs dans le tableau de bord : les supprimer laisserait des références mortes. */
async function roleUsages(ctx: ServiceContext, roleId: string): Promise<string[]> {
  const usages: string[] = [];
  const cfg = await loadModuleConfig(ctx, 'roles');
  if (cfg.joinRoleIds.includes(roleId) || cfg.conditionalRoles.some((c) => c.roleId === roleId)) usages.push('rôles d’arrivée automatiques');
  const panels = await ctx.prisma.rolePanel.findMany({ where: { guildId: ctx.guildId }, select: { title: true, roles: true } });
  for (const p of panels) if ((p.roles as { roleId: string }[]).some((r) => r.roleId === roleId)) usages.push(`panneau de rôles « ${p.title} »`);
  if ((await ctx.prisma.discordRoleMapping.count({ where: { guildId: ctx.guildId, discordRoleId: roleId } })) > 0) usages.push('accès au tableau de bord');
  return usages;
}

/** Supprime un rôle : refusé s'il est géré par une intégration, au-dessus de l'acteur/du bot, ou encore utilisé par le bot. */
export async function deleteRole(ctx: ServiceContext, actor: Actor, roleId: string) {
  await requirePermission(ctx, actor, 'role.manage', { targetId: roleId });
  const role = (await ctx.gateway.listRoles()).find((r) => r.id === roleId);
  if (!role) throw new NotFoundError('Rôle introuvable.');
  if (role.managed) throw new ValidationError('Ce rôle est géré par une intégration : il ne peut pas être supprimé ici.');
  await assertBelowBot(ctx, actor, role.position);
  const usages = await roleUsages(ctx, roleId);
  if (usages.length > 0) throw new ValidationError(`Ce rôle est encore utilisé (${usages.join(' ; ')}). Retirez-le d’abord de ces réglages.`);
  await ctx.gateway.deleteRole(roleId, `Supprimé par ${actor.discordUserId}`);
  await audit(ctx, { actor, action: 'role.delete', targetId: roleId, before: { name: role.name, permissions: role.permissions, color: role.color, position: role.position } });
}

/** Copie un rôle (nom, couleur, options, permissions) ; les permissions dangereuses exigent le même droit que pour une création. */
export async function duplicateRole(ctx: ServiceContext, actor: Actor, roleId: string, input: { name?: string | undefined } = {}) {
  await requirePermission(ctx, actor, 'role.manage', { targetId: roleId });
  const role = (await ctx.gateway.listRoles()).find((r) => r.id === roleId);
  if (!role) throw new NotFoundError('Rôle introuvable.');
  const copy = { name: (input.name?.trim() || `${role.name} (copie)`).slice(0, 100), color: role.color, hoist: role.hoist, mentionable: role.mentionable, permissions: role.permissions };
  await assertMayGrantDangerous(ctx, actor, copy.permissions);
  const created = await ctx.gateway.createRole(copy, `Copie de ${role.name} par ${actor.discordUserId}`);
  await audit(ctx, { actor, action: 'role.create', targetId: created.id, meta: { duplicateOf: roleId }, after: { name: created.name, permissions: created.permissions } });
  return created;
}

/** Déplace un rôle dans la hiérarchie (jamais au-dessus du bot ni de l'acteur). */
export async function moveRole(ctx: ServiceContext, actor: Actor, roleId: string, position: number) {
  await requirePermission(ctx, actor, 'role.manage', { targetId: roleId });
  const role = (await ctx.gateway.listRoles()).find((r) => r.id === roleId);
  if (!role) throw new NotFoundError('Rôle introuvable.');
  if (role.managed) throw new ValidationError('Ce rôle est géré par une intégration.');
  await assertBelowBot(ctx, actor, role.position);
  await assertBelowBot(ctx, actor, position);
  if (position === role.position) return role;
  const moved = await ctx.gateway.setRolePosition(roleId, position, `Déplacé par ${actor.discordUserId}`);
  await audit(ctx, { actor, action: 'role.move', targetId: roleId, before: { position: role.position }, after: { position: moved.position } });
  return moved;
}

// ---------- rôles automatiques à l'arrivée ----------

const SYSTEM: Actor = { source: 'system', discordUserId: 'system' };

/** Donne les rôles d'arrivée configurés ; ignore silencieusement un rôle devenu invalide (supprimé, dangereux, hors hiérarchie). */
export async function applyJoinRoles(ctx: ServiceContext, memberId: string): Promise<string[]> {
  const cfg = await loadModuleConfig(ctx, 'roles');
  if (!cfg.enabled) return [];
  const member = await ctx.gateway.getMember(memberId);
  if (!member || member.isBot) return [];
  const [roles, bot] = await Promise.all([ctx.gateway.listRoles(), ctx.gateway.getBotMember()]);
  const ageDays = (ctx.now().getTime() - member.accountCreatedAt.getTime()) / 86_400_000;
  const wanted = [...cfg.joinRoleIds, ...cfg.conditionalRoles.filter((c) => ageDays >= c.minAccountAgeDays).map((c) => c.roleId)];
  const given: string[] = [];
  for (const id of new Set(wanted)) {
    const role = roles.find((r) => r.id === id);
    if (!role || role.managed || role.position >= bot.highestRolePosition || dangerousPermissions(role.permissions).length > 0) {
      ctx.logger.warn({ roleId: id }, 'rôle d’arrivée ignoré (invalide ou dangereux)');
      continue;
    }
    if (member.roleIds.includes(id)) continue;
    try {
      await ctx.gateway.addRole(memberId, id, 'Rôle automatique à l’arrivée');
      given.push(id);
      if (cfg.joinRoleRemoveAfterMs && cfg.joinRoleIds.includes(id)) {
        await schedule(ctx, {
          type: 'role.remove-after',
          runAt: new Date(ctx.now().getTime() + cfg.joinRoleRemoveAfterMs),
          payload: { memberId, roleId: id },
          dedupeKey: `role.remove-after:${memberId}:${id}`,
        });
      }
    } catch (error) {
      ctx.logger.warn({ err: error, roleId: id }, 'rôle d’arrivée non attribué');
    }
  }
  if (given.length > 0) await audit(ctx, { actor: SYSTEM, action: 'role.auto-assign', targetId: memberId, meta: { roleIds: given } });
  return given;
}

/** Retrait différé : un membre parti ou un rôle déjà retiré n'est pas une erreur. */
export async function removeRoleAfterDelay(ctx: ServiceContext, memberId: string, roleId: string): Promise<void> {
  const member = await ctx.gateway.getMember(memberId);
  if (!member || !member.roleIds.includes(roleId)) return;
  await ctx.gateway.removeRole(memberId, roleId, 'Fin du rôle d’arrivée');
  await audit(ctx, { actor: SYSTEM, action: 'role.auto-remove', targetId: memberId, meta: { roleId } });
}

export function registerRoleJobs(registry: JobRegistry): void {
  registry.register('role.remove-after', (ctx, payload) => {
    const p = payload as { memberId: string; roleId: string };
    return removeRoleAfterDelay(ctx, p.memberId, p.roleId);
  });
}

// ---------- salons ----------

export async function listManagedChannels(ctx: ServiceContext, actor: Actor) {
  await requirePermission(ctx, actor, 'channel.manage');
  return ctx.gateway.listChannels();
}
