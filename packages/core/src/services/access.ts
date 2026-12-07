import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors';
import {
  ALL_PERMISSIONS,
  INTERNAL_ROLES,
  ROLE_RANK,
  resolveGrants,
  type InternalRoleName,
  type PermissionKey,
  type PermissionOverrides,
} from '../permissions';
import { audit, requirePermission } from './audit';

export interface AccessDecision {
  allowed: boolean;
  role: InternalRoleName | null;
  grants: ReadonlySet<PermissionKey>;
}

const DENIED: AccessDecision = { allowed: false, role: null, grants: new Set() };

function isRole(value: string): value is InternalRoleName {
  return (INTERNAL_ROLES as readonly string[]).includes(value);
}

function parseOverrides(grant: string[], deny: string[]): PermissionOverrides {
  const known = new Set<string>(ALL_PERMISSIONS);
  return {
    grant: grant.filter((k): k is PermissionKey => known.has(k)),
    deny: deny.filter((k): k is PermissionKey => known.has(k)),
  };
}

/**
 * Décide si un utilisateur Discord peut utiliser le dashboard / les commandes, et avec quels droits.
 * Ordre : OWNER_DISCORD_IDS → entrée explicite → mapping rôle Discord → propriétaire / Administrateur Discord.
 */
export async function resolveAccess(ctx: ServiceContext, discordUserId: string): Promise<AccessDecision> {
  if (ctx.ownerIds.includes(discordUserId)) {
    return { allowed: true, role: 'SUPER_ADMIN', grants: resolveGrants('SUPER_ADMIN') };
  }
  const member = await ctx.gateway.getMember(discordUserId);
  if (!member) return DENIED;

  const explicit = await ctx.prisma.dashboardAccess.findUnique({
    where: { guildId_userId: { guildId: ctx.guildId, userId: discordUserId } },
  });
  if (explicit && isRole(explicit.roleName)) {
    return {
      allowed: true,
      role: explicit.roleName,
      grants: resolveGrants(explicit.roleName, parseOverrides(explicit.grant, explicit.deny)),
    };
  }

  const mappings = await ctx.prisma.discordRoleMapping.findMany({
    where: { guildId: ctx.guildId, discordRoleId: { in: member.roleIds } },
  });
  const mapped = mappings
    .map((m) => m.roleName)
    .filter(isRole)
    .sort((a, b) => ROLE_RANK[b] - ROLE_RANK[a])[0];
  if (mapped) return { allowed: true, role: mapped, grants: resolveGrants(mapped) };

  const roles = await ctx.gateway.listRoles();
  const isDiscordAdmin = roles.some((r) => member.roleIds.includes(r.id) && r.permissions.includes('Administrator'));
  if (member.isOwner || isDiscordAdmin) {
    return { allowed: true, role: 'ADMIN', grants: resolveGrants('ADMIN') };
  }
  return DENIED;
}

/** Droits effectifs d'un acteur : `system` et `automod` reçoivent tout, les autres passent par resolveAccess. */
export async function grantsForActor(ctx: ServiceContext, actor: Actor): Promise<ReadonlySet<PermissionKey>> {
  if (actor.source === 'system' || actor.source === 'automod') return new Set(ALL_PERMISSIONS);
  return (await resolveAccess(ctx, actor.discordUserId)).grants;
}

async function actorRole(ctx: ServiceContext, actor: Actor): Promise<{ role: InternalRoleName; grants: ReadonlySet<PermissionKey> }> {
  if (actor.source === 'system' || actor.source === 'automod') {
    return { role: 'SUPER_ADMIN', grants: new Set(ALL_PERMISSIONS) };
  }
  const access = await resolveAccess(ctx, actor.discordUserId);
  if (!access.allowed || !access.role) throw new ForbiddenError();
  return { role: access.role, grants: access.grants };
}

function assertMayManage(actorRoleName: InternalRoleName, target: InternalRoleName): void {
  if (actorRoleName === 'SUPER_ADMIN') return;
  if (ROLE_RANK[actorRoleName] <= ROLE_RANK[target]) {
    throw new ForbiddenError('Vous ne pouvez gérer que des rôles de rang strictement inférieur au vôtre.');
  }
}

export interface GrantAccessInput {
  userId: string;
  role: InternalRoleName;
  overrides?: PermissionOverrides;
}

export async function grantAccess(ctx: ServiceContext, actor: Actor, input: GrantAccessInput): Promise<void> {
  await requirePermission(ctx, actor, 'access.manage', { targetId: input.userId });
  if (!isRole(input.role)) throw new ValidationError('Rôle interne inconnu.');
  if (input.userId === actor.discordUserId) {
    throw new ForbiddenError('Vous ne pouvez pas modifier votre propre accès.');
  }
  const self = await actorRole(ctx, actor);
  assertMayManage(self.role, input.role);

  for (const key of input.overrides?.grant ?? []) {
    if (!self.grants.has(key)) {
      throw new ForbiddenError(`Vous ne pouvez pas accorder une permission que vous n'avez pas (${key}).`);
    }
  }
  if (!(await ctx.gateway.getMember(input.userId))) throw new NotFoundError('Ce membre n’est pas sur le serveur.');

  const where = { guildId_userId: { guildId: ctx.guildId, userId: input.userId } };
  const existing = await ctx.prisma.dashboardAccess.findUnique({ where });
  if (existing && isRole(existing.roleName)) assertMayManage(self.role, existing.roleName);

  const data = {
    roleName: input.role,
    grant: [...(input.overrides?.grant ?? [])],
    deny: [...(input.overrides?.deny ?? [])],
    createdBy: actor.discordUserId,
  };
  await ctx.prisma.dashboardAccess.upsert({
    where,
    create: { guildId: ctx.guildId, userId: input.userId, ...data },
    update: data,
  });
  await audit(ctx, {
    actor,
    action: 'access.grant',
    targetId: input.userId,
    before: existing ? { role: existing.roleName, grant: existing.grant, deny: existing.deny } : null,
    after: { role: input.role, grant: data.grant, deny: data.deny },
  });
}

export async function revokeAccess(ctx: ServiceContext, actor: Actor, userId: string): Promise<void> {
  await requirePermission(ctx, actor, 'access.manage', { targetId: userId });
  const where = { guildId_userId: { guildId: ctx.guildId, userId } };
  const existing = await ctx.prisma.dashboardAccess.findUnique({ where });
  if (!existing) throw new NotFoundError('Aucun accès explicite pour cet utilisateur.');

  const self = await actorRole(ctx, actor);
  if (isRole(existing.roleName)) assertMayManage(self.role, existing.roleName);

  if (existing.roleName === 'SUPER_ADMIN') {
    const otherEntries = await ctx.prisma.dashboardAccess.count({
      where: { guildId: ctx.guildId, roleName: 'SUPER_ADMIN', NOT: { userId } },
    });
    const otherOwners = ctx.ownerIds.filter((id) => id !== userId).length;
    if (otherEntries + otherOwners === 0) {
      throw new ForbiddenError('Impossible de retirer le dernier Super Administrateur.');
    }
  }
  await ctx.prisma.dashboardAccess.delete({ where });
  await audit(ctx, {
    actor,
    action: 'access.revoke',
    targetId: userId,
    before: { role: existing.roleName, grant: existing.grant, deny: existing.deny },
  });
}

export async function setRoleMapping(
  ctx: ServiceContext,
  actor: Actor,
  input: { discordRoleId: string; role: InternalRoleName | null },
): Promise<void> {
  await requirePermission(ctx, actor, 'access.manage', { targetId: input.discordRoleId });
  const self = await actorRole(ctx, actor);
  const where = { guildId_discordRoleId: { guildId: ctx.guildId, discordRoleId: input.discordRoleId } };
  const existing = await ctx.prisma.discordRoleMapping.findUnique({ where });
  if (existing && isRole(existing.roleName)) assertMayManage(self.role, existing.roleName);

  if (input.role === null) {
    if (existing) await ctx.prisma.discordRoleMapping.delete({ where });
  } else {
    if (!isRole(input.role)) throw new ValidationError('Rôle interne inconnu.');
    assertMayManage(self.role, input.role);
    await ctx.prisma.discordRoleMapping.upsert({
      where,
      create: { guildId: ctx.guildId, discordRoleId: input.discordRoleId, roleName: input.role },
      update: { roleName: input.role },
    });
  }
  await audit(ctx, {
    actor,
    action: 'access.mapping',
    targetId: input.discordRoleId,
    before: existing ? { role: existing.roleName } : null,
    after: { role: input.role },
  });
}

export async function listAccess(ctx: ServiceContext, actor: Actor) {
  await requirePermission(ctx, actor, 'access.manage');
  const [entries, mappings] = await Promise.all([
    ctx.prisma.dashboardAccess.findMany({ where: { guildId: ctx.guildId }, orderBy: { createdAt: 'asc' } }),
    ctx.prisma.discordRoleMapping.findMany({ where: { guildId: ctx.guildId } }),
  ]);
  return { entries, mappings, ownerIds: [...ctx.ownerIds] };
}
