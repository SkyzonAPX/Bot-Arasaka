import type { Prisma } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors';
import type { GatewayMember } from '../ports/discordGateway';
import { audit, requirePermission } from './audit';
import { visibleAuditWhere } from './auditScope';
import { listTags, recordSensitiveRead } from './memberProfile';
import type { Page } from './sanctions';

export interface MemberView {
  userId: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  joinedAt: Date | null;
  accountCreatedAt: Date | null;
  leftAt: Date | null;
  roleIds: string[];
}

export type MemberSort = 'joined_desc' | 'joined_asc' | 'name';

export interface MemberFilter {
  query?: string | undefined;
  roleId?: string | undefined;
  status?: 'present' | 'left' | undefined;
  sort?: MemberSort | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

const MAX_NOTE = 2000;

function toView(p: MemberView): MemberView {
  return {
    userId: p.userId,
    username: p.username,
    displayName: p.displayName,
    avatar: p.avatar,
    joinedAt: p.joinedAt,
    accountCreatedAt: p.accountCreatedAt,
    leftAt: p.leftAt,
    roleIds: p.roleIds,
  };
}

// ---------- synchronisation ----------

/** Enregistre (ou rafraîchit) le profil d'un membre présent. N'écrase pas un profil effacé (RGPD). */
export async function syncMember(ctx: ServiceContext, member: GatewayMember): Promise<void> {
  const existing = await ctx.prisma.memberProfile.findUnique({
    where: { guildId_userId: { guildId: ctx.guildId, userId: member.id } },
    select: { erasedAt: true },
  });
  if (existing?.erasedAt) return;
  const data = {
    username: member.username,
    displayName: member.displayName,
    avatar: member.avatarUrl ?? null,
    banner: member.bannerUrl ?? null,
    joinedAt: member.joinedAt ?? null,
    accountCreatedAt: member.accountCreatedAt,
    roleIds: member.roleIds,
    leftAt: null,
  };
  await ctx.prisma.memberProfile.upsert({
    where: { guildId_userId: { guildId: ctx.guildId, userId: member.id } },
    create: { guildId: ctx.guildId, userId: member.id, ...data },
    update: data,
  });
}

export async function recordMemberJoin(ctx: ServiceContext, member: GatewayMember): Promise<void> {
  await syncMember(ctx, member);
  await ctx.bus.emit({
    type: 'member.joined',
    guildId: ctx.guildId,
    at: ctx.now(),
    data: { userId: member.id, username: member.username },
  });
}

export async function recordMemberLeave(ctx: ServiceContext, userId: string, username: string): Promise<void> {
  await ctx.prisma.memberProfile.updateMany({
    where: { guildId: ctx.guildId, userId, leftAt: null },
    data: { leftAt: ctx.now() },
  });
  await ctx.bus.emit({ type: 'member.left', guildId: ctx.guildId, at: ctx.now(), data: { userId, username } });
}

/** Resynchronise les membres connus de Discord (au plus 1000). Renvoie le nombre de profils mis à jour. */
export async function syncAllMembers(ctx: ServiceContext): Promise<number> {
  const members = await ctx.gateway.listMembers({ limit: 1000 });
  for (const m of members) await syncMember(ctx, m);
  if (members.length < 1000) {
    const present = new Set(members.map((m) => m.id));
    const known = await ctx.prisma.memberProfile.findMany({
      where: { guildId: ctx.guildId, leftAt: null },
      select: { userId: true },
    });
    const gone = known.map((s) => s.userId).filter((id) => !present.has(id));
    if (gone.length > 0) {
      await ctx.prisma.memberProfile.updateMany({
        where: { guildId: ctx.guildId, userId: { in: gone } },
        data: { leftAt: ctx.now() },
      });
    }
  }
  return members.length;
}

/** Instantané horaire : effectif, arrivées et départs depuis le précédent instantané. */
export async function takeMemberSnapshot(ctx: ServiceContext): Promise<void> {
  const guild = await ctx.gateway.getGuild();
  const now = ctx.now();
  const last = await ctx.prisma.memberSnapshot.findFirst({ where: { guildId: ctx.guildId }, orderBy: { at: 'desc' } });
  const since = last?.at ?? new Date(now.getTime() - 60 * 60 * 1000);
  const [joins, leaves] = await Promise.all([
    ctx.prisma.memberProfile.count({ where: { guildId: ctx.guildId, joinedAt: { gt: since, lte: now } } }),
    ctx.prisma.memberProfile.count({ where: { guildId: ctx.guildId, leftAt: { gt: since, lte: now } } }),
  ]);
  await ctx.prisma.memberSnapshot.create({
    data: { guildId: ctx.guildId, at: now, memberCount: guild.memberCount, joins, leaves },
  });
}

// ---------- consultation ----------

export async function listMembers(ctx: ServiceContext, actor: Actor, filter: MemberFilter = {}): Promise<Page<MemberView>> {
  await requirePermission(ctx, actor, 'member.view');
  const pageSize = Math.min(Math.max(filter.pageSize ?? 25, 1), 100);
  const page = Math.max(filter.page ?? 0, 0);

  const where: Prisma.MemberProfileWhereInput = { guildId: ctx.guildId, erasedAt: null };
  const query = filter.query?.trim();
  if (query) {
    where.OR = [
      { username: { contains: query, mode: 'insensitive' } },
      { displayName: { contains: query, mode: 'insensitive' } },
      { userId: query },
    ];
  }
  if (filter.roleId) where.roleIds = { has: filter.roleId };
  if (filter.status === 'present') where.leftAt = null;
  if (filter.status === 'left') where.leftAt = { not: null };

  const sort = filter.sort ?? 'joined_desc';
  const orderBy: Prisma.MemberProfileOrderByWithRelationInput[] =
    sort === 'name'
      ? [{ username: 'asc' }]
      : [{ joinedAt: { sort: sort === 'joined_asc' ? 'asc' : 'desc', nulls: 'last' } }, { userId: 'asc' }];

  const [rows, total] = await Promise.all([
    ctx.prisma.memberProfile.findMany({ where, orderBy, skip: page * pageSize, take: pageSize }),
    ctx.prisma.memberProfile.count({ where }),
  ]);
  return { items: rows.map(toView), total, page, pageSize };
}

export async function getMemberProfile(ctx: ServiceContext, actor: Actor, userId: string) {
  await requirePermission(ctx, actor, 'member.view', { targetId: userId });
  const grants = await ctx.grantsFor(actor);
  const [profile, live] = await Promise.all([
    ctx.prisma.memberProfile.findUnique({ where: { guildId_userId: { guildId: ctx.guildId, userId } } }),
    ctx.gateway.getMember(userId),
  ]);
  if ((!profile && !live) || profile?.erasedAt) throw new NotFoundError('Membre introuvable.');

  const canSanctions = grants.has('sanction.view');
  const canNotes = grants.has('member.note');
  const canAudit = grants.has('log.read');
  const canTags = grants.has('member.tags');
  const canInternal = grants.has('member.profile');
  const canActivity = grants.has('activity.read');
  const [sanctions, activeWarns, notes, actions, banned, tags, nicknameHistory, staffInterventions] = await Promise.all([
    canSanctions
      ? ctx.prisma.sanction.findMany({ where: { guildId: ctx.guildId, targetId: userId }, orderBy: { caseNumber: 'desc' }, take: 50 })
      : Promise.resolve(null),
    canSanctions
      ? ctx.prisma.sanction.count({ where: { guildId: ctx.guildId, targetId: userId, type: 'WARN', status: 'ACTIVE' } })
      : Promise.resolve(null),
    canNotes
      ? ctx.prisma.staffNote.findMany({ where: { guildId: ctx.guildId, targetId: userId }, orderBy: { createdAt: 'desc' } })
      : Promise.resolve(null),
    canAudit
      ? ctx.prisma.auditLog.findMany({
          where: { guildId: ctx.guildId, targetId: userId, ...visibleAuditWhere(grants, actor) },
          select: { id: true, action: true, actorId: true, source: true, outcome: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 50,
        })
      : Promise.resolve(null),
    live ? Promise.resolve(false) : ctx.gateway.isBanned(userId),
    canTags ? listTags(ctx, userId) : Promise.resolve(null),
    canActivity
      ? ctx.prisma.nicknameChange.findMany({ where: { guildId: ctx.guildId, userId }, orderBy: { at: 'desc' }, take: 20 })
      : Promise.resolve(null),
    grants.has('audit.read') ? ctx.prisma.auditLog.count({ where: { guildId: ctx.guildId, targetId: userId, ...visibleAuditWhere(grants, actor) } }) : Promise.resolve(null),
  ]);
  if (notes) await recordSensitiveRead(ctx, actor, { kind: 'notes', targetId: userId });
  if (canInternal) await recordSensitiveRead(ctx, actor, { kind: 'profile', targetId: userId });

  return {
    userId,
    present: live !== null,
    banned,
    username: live?.username ?? profile?.username ?? userId,
    displayName: live?.displayName ?? profile?.displayName ?? null,
    nickname: live?.nickname ?? null,
    avatar: live?.avatarUrl ?? profile?.avatar ?? null,
    banner: live?.bannerUrl ?? profile?.banner ?? null,
    joinedAt: live?.joinedAt ?? profile?.joinedAt ?? null,
    accountCreatedAt: live?.accountCreatedAt ?? profile?.accountCreatedAt ?? null,
    leftAt: profile?.leftAt ?? null,
    roleIds: live?.roleIds ?? profile?.roleIds ?? [],
    timeoutUntil: live?.timeoutUntil ?? null,
    isBot: live?.isBot ?? false,
    sanctions,
    activeWarns,
    notes,
    actions,
    tags,
    category: canInternal ? (profile?.category ?? null) : null,
    trustLevel: canInternal ? (profile?.trustLevel ?? 0) : null,
    watchStatus: canInternal ? (profile?.watchStatus ?? 'none') : null,
    messageCount: canActivity ? (profile?.messageCount ?? 0) : null,
    lastActivityAt: canActivity ? (profile?.lastActivityAt ?? null) : null,
    presence: live?.presence ?? null,
    nicknameHistory,
    moderationStatus: canSanctions ? { activeWarns: activeWarns ?? 0, timeoutUntil: live?.timeoutUntil ?? null, banned } : null,
    staffInterventions,
  };
}

// ---------- notes internes ----------

export async function addNote(ctx: ServiceContext, actor: Actor, input: { targetId: string; content: string }) {
  await requirePermission(ctx, actor, 'member.note', { targetId: input.targetId });
  const content = input.content.trim();
  if (!content) throw new ValidationError('La note est vide.');
  if (content.length > MAX_NOTE) throw new ValidationError(`Une note ne doit pas dépasser ${MAX_NOTE} caractères.`);
  const note = await ctx.prisma.staffNote.create({
    data: { guildId: ctx.guildId, targetId: input.targetId, authorId: actor.discordUserId, content, createdAt: ctx.now() },
  });
  await audit(ctx, { actor, action: 'member.note.add', targetId: input.targetId, after: { noteId: note.id } });
  return note;
}

export async function deleteNote(ctx: ServiceContext, actor: Actor, noteId: string): Promise<void> {
  await requirePermission(ctx, actor, 'member.note');
  const note = await ctx.prisma.staffNote.findFirst({ where: { id: noteId, guildId: ctx.guildId } });
  if (!note) throw new NotFoundError('Note introuvable.');
  const grants = await ctx.grantsFor(actor);
  if (note.authorId !== actor.discordUserId && !grants.has('access.manage')) {
    throw new ForbiddenError('Seul l’auteur d’une note (ou un administrateur des accès) peut la supprimer.');
  }
  await ctx.prisma.staffNote.delete({ where: { id: noteId } });
  await audit(ctx, {
    actor,
    action: 'member.note.delete',
    targetId: note.targetId,
    before: { noteId, authorId: note.authorId },
  });
}
