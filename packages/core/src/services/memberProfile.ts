import { randomUUID } from 'node:crypto';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import type { PermissionKey } from '../permissions';
import { audit, requirePermission } from './audit';
import { resolveAccess } from './access';
import { guardMember, guardRole } from './moderation';

const TAG_RE = /^[a-z0-9_-]{1,32}$/;
const MAX_TAGS = 20;
const MAX_CATEGORY = 40;
const MAX_REASON = 512;
const SENSITIVE_WINDOW_MS = 5 * 60_000;

export const WATCH_STATUSES = ['none', 'watch', 'restricted'] as const;
export type WatchStatus = (typeof WATCH_STATUSES)[number];

function cleanReason(reason: string | undefined, required: boolean): string | undefined {
  const r = reason?.trim();
  if (required && !r) throw new ValidationError('Un motif est obligatoire pour cette action.');
  if (r && r.length > MAX_REASON) throw new ValidationError(`Le motif ne doit pas dépasser ${MAX_REASON} caractères.`);
  return r || undefined;
}

async function ensureProfile(ctx: ServiceContext, userId: string) {
  const key = { guildId_userId: { guildId: ctx.guildId, userId } };
  const existing = await ctx.prisma.memberProfile.findUnique({ where: key });
  if (existing?.erasedAt) throw new NotFoundError('Membre introuvable.');
  if (existing) return existing;
  const live = await ctx.gateway.getMember(userId);
  if (!live) throw new NotFoundError('Membre introuvable.');
  return ctx.prisma.memberProfile.create({ data: { guildId: ctx.guildId, userId, username: live.username, roleIds: live.roleIds } });
}

// ---------- étiquettes ----------

export async function listTags(ctx: ServiceContext, userId: string): Promise<string[]> {
  const rows = await ctx.prisma.memberTag.findMany({ where: { guildId: ctx.guildId, userId }, orderBy: { tag: 'asc' } });
  return rows.map((r) => r.tag);
}

export async function addTag(ctx: ServiceContext, actor: Actor, input: { userId: string; tag: string }): Promise<string[]> {
  const tag = input.tag.trim().toLowerCase();
  if (!TAG_RE.test(tag)) throw new ValidationError('Étiquette invalide : 1 à 32 caractères parmi a-z, 0-9, « _ » et « - ».');
  await guardMember(ctx, actor, 'member.tags', input.userId);
  await ensureProfile(ctx, input.userId);
  const before = await listTags(ctx, input.userId);
  if (before.includes(tag)) return before;
  if (before.length >= MAX_TAGS) throw new ValidationError(`Un membre ne peut pas avoir plus de ${MAX_TAGS} étiquettes.`);
  await ctx.prisma.memberTag.create({ data: { guildId: ctx.guildId, userId: input.userId, tag, createdBy: actor.discordUserId, createdAt: ctx.now() } });
  const after = await listTags(ctx, input.userId);
  await audit(ctx, { actor, action: 'member.tag.add', targetId: input.userId, oldValue: { tags: before }, newValue: { tags: after } });
  return after;
}

export async function removeTag(ctx: ServiceContext, actor: Actor, input: { userId: string; tag: string }): Promise<string[]> {
  const tag = input.tag.trim().toLowerCase();
  await guardMember(ctx, actor, 'member.tags', input.userId);
  const before = await listTags(ctx, input.userId);
  if (!before.includes(tag)) throw new NotFoundError('Cette étiquette n’existe pas sur ce membre.');
  await ctx.prisma.memberTag.delete({ where: { guildId_userId_tag: { guildId: ctx.guildId, userId: input.userId, tag } } });
  const after = before.filter((t) => t !== tag);
  await audit(ctx, { actor, action: 'member.tag.remove', targetId: input.userId, oldValue: { tags: before }, newValue: { tags: after } });
  return after;
}

// ---------- catégorie, confiance, surveillance (données internes) ----------

export async function setMemberCategory(ctx: ServiceContext, actor: Actor, input: { userId: string; category: string | null }): Promise<void> {
  const category = input.category?.trim() || null;
  if (category && category.length > MAX_CATEGORY) throw new ValidationError(`La catégorie ne doit pas dépasser ${MAX_CATEGORY} caractères.`);
  await guardMember(ctx, actor, 'member.profile', input.userId);
  const p = await ensureProfile(ctx, input.userId);
  await ctx.prisma.memberProfile.update({ where: { guildId_userId: { guildId: ctx.guildId, userId: input.userId } }, data: { category } });
  await audit(ctx, { actor, action: 'member.category', targetId: input.userId, oldValue: { category: p.category }, newValue: { category } });
}

export async function setTrustLevel(ctx: ServiceContext, actor: Actor, input: { userId: string; level: number; reason: string }): Promise<void> {
  if (!Number.isInteger(input.level) || input.level < 0 || input.level > 5) throw new ValidationError('Le niveau de confiance est un entier de 0 à 5.');
  const reason = cleanReason(input.reason, true);
  await guardMember(ctx, actor, 'member.profile', input.userId);
  const p = await ensureProfile(ctx, input.userId);
  await ctx.prisma.memberProfile.update({ where: { guildId_userId: { guildId: ctx.guildId, userId: input.userId } }, data: { trustLevel: input.level } });
  await audit(ctx, { actor, action: 'member.trust', targetId: input.userId, reason, oldValue: { trustLevel: p.trustLevel }, newValue: { trustLevel: input.level } });
}

export async function setWatchStatus(ctx: ServiceContext, actor: Actor, input: { userId: string; status: WatchStatus; reason: string }): Promise<void> {
  if (!WATCH_STATUSES.includes(input.status)) throw new ValidationError('Statut de surveillance inconnu.');
  const reason = cleanReason(input.reason, true);
  await guardMember(ctx, actor, 'member.profile', input.userId);
  const p = await ensureProfile(ctx, input.userId);
  await ctx.prisma.memberProfile.update({ where: { guildId_userId: { guildId: ctx.guildId, userId: input.userId } }, data: { watchStatus: input.status } });
  await audit(ctx, { actor, action: 'member.watch', targetId: input.userId, reason, oldValue: { watchStatus: p.watchStatus }, newValue: { watchStatus: input.status } });
}

// ---------- traçabilité des consultations sensibles ----------

export type SensitiveKind = 'notes' | 'messages' | 'audit' | 'profile';

/** Inscrit une consultation de données sensibles (une seule entrée par acteur + cible + type sur 5 minutes). */
export async function recordSensitiveRead(ctx: ServiceContext, actor: Actor, input: { kind: SensitiveKind; targetId?: string | undefined }): Promise<void> {
  const since = new Date(ctx.now().getTime() - SENSITIVE_WINDOW_MS);
  const recent = await ctx.prisma.auditLog.findFirst({
    where: {
      guildId: ctx.guildId,
      action: 'sensitive.read',
      actorId: actor.discordUserId,
      targetId: input.targetId ?? null,
      createdAt: { gte: since },
      meta: { path: ['kind'], equals: input.kind },
    },
    select: { id: true },
  });
  if (recent) return;
  await audit(ctx, { actor, action: 'sensitive.read', targetId: input.targetId, meta: { kind: input.kind } });
}

// ---------- rôles ----------

/** Remplace l'ensemble des rôles : tout est validé avant la moindre modification. */
export async function replaceRoles(
  ctx: ServiceContext,
  actor: Actor,
  input: { userId: string; roleIds: string[]; reason: string },
): Promise<{ added: string[]; removed: string[] }> {
  const reason = cleanReason(input.reason, true);
  await guardMember(ctx, actor, 'member.role', input.userId);
  const live = await ctx.gateway.getMember(input.userId);
  if (!live) throw new NotFoundError('Membre introuvable sur le serveur.');
  const target = new Set(input.roleIds);
  const current = new Set(live.roleIds);
  const added = [...target].filter((r) => !current.has(r));
  const removed = [...current].filter((r) => !target.has(r));
  for (const r of [...added, ...removed]) await guardRole(ctx, actor, r);
  const correlated: Actor = { ...actor, correlationId: actor.correlationId ?? randomUUID() };
  for (const r of added) {
    await ctx.gateway.addRole(input.userId, r, reason);
    await audit(ctx, { actor: correlated, action: 'member.role.add', targetId: input.userId, reason, newValue: { roleId: r } });
  }
  for (const r of removed) {
    await ctx.gateway.removeRole(input.userId, r, reason);
    await audit(ctx, { actor: correlated, action: 'member.role.remove', targetId: input.userId, reason, oldValue: { roleId: r } });
  }
  return { added, removed };
}

export async function assignCase(ctx: ServiceContext, actor: Actor, input: { caseId: string; moderatorId: string }): Promise<void> {
  await requirePermission(ctx, actor, 'sanction.revert');
  const c = await ctx.prisma.modCase.findFirst({ where: { id: input.caseId, guildId: ctx.guildId } });
  if (!c) throw new NotFoundError('Dossier introuvable.');
  const access = await resolveAccess(ctx, input.moderatorId);
  if (!access.allowed) throw new ValidationError('Ce membre n’a pas d’accès interne : il ne peut pas se voir attribuer un dossier.');
  await ctx.prisma.modCase.update({ where: { id: c.id }, data: { assigneeId: input.moderatorId } });
  await audit(ctx, { actor, action: 'case.assign', targetId: c.targetId, oldValue: { assigneeId: c.assigneeId }, newValue: { assigneeId: input.moderatorId }, meta: { caseId: c.id } });
}

export async function getEffectivePermissions(
  ctx: ServiceContext,
  actor: Actor,
  userId: string,
): Promise<{ role: string | null; grants: PermissionKey[]; highestDiscordRole: { id: string; name: string; position: number } | null }> {
  await requirePermission(ctx, actor, 'member.view', { targetId: userId });
  const [access, live, roles] = await Promise.all([resolveAccess(ctx, userId), ctx.gateway.getMember(userId), ctx.gateway.listRoles()]);
  const mine = roles.filter((r) => live?.roleIds.includes(r.id)).sort((a, b) => b.position - a.position);
  const top = mine[0];
  return {
    role: access.role,
    grants: [...access.grants].sort(),
    highestDiscordRole: top ? { id: top.id, name: top.name, position: top.position } : null,
  };
}
