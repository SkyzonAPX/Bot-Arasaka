import type { Prisma, Sanction, SanctionStatus, SanctionType } from '@prisma/client';
import type { WarnThreshold } from '@arasaka/shared';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { nextCaseNumber } from '../db';
import { NotFoundError, ValidationError } from '../errors';
import type { PermissionKey } from '../permissions';
import { audit, requirePermission } from './audit';
import { onSanctionCreated } from './automations';
import { loadModerationConfig } from './moderationConfig';
import { schedule, type JobRegistry } from './scheduler';

/** Permission requise pour créer une sanction d'un type donné. */
export const SANCTION_PERMISSION: Record<SanctionType, PermissionKey> = {
  WARN: 'member.warn',
  TIMEOUT: 'member.timeout',
  KICK: 'member.kick',
  BAN: 'member.ban',
  UNBAN: 'member.unban',
  SOFTBAN: 'member.ban',
  PURGE: 'message.purge',
  LOCK: 'channel.manage',
  UNLOCK: 'channel.manage',
  SLOWMODE: 'channel.manage',
  NICKNAME: 'member.nickname',
  ROLE: 'member.role',
  VOICE_DISCONNECT: 'member.timeout',
  CUSTOM: 'member.warn',
};

const LASTING: ReadonlySet<SanctionType> = new Set(['WARN', 'TIMEOUT', 'BAN']);
const REVERTIBLE: ReadonlySet<SanctionType> = new Set(['WARN', 'TIMEOUT', 'BAN', 'ROLE']);
const DAY_MS = 24 * 60 * 60 * 1000;

export interface RecordSanctionInput {
  targetId: string;
  type: SanctionType;
  moderatorId: string;
  source: string;
  reason?: string | undefined;
  durationMs?: number | undefined;
  caseId?: string | undefined;
  meta?: Record<string, unknown> | undefined;
}

/**
 * Écrit une sanction (numéro de cas, événement d'historique, événement temps réel, expiration planifiée).
 * Ne vérifie PAS les permissions : à appeler depuis un service qui l'a déjà fait.
 */
export async function recordSanction(ctx: ServiceContext, input: RecordSanctionInput): Promise<Sanction> {
  const now = ctx.now();
  const config = await loadModerationConfig(ctx);

  let durationMs = input.durationMs;
  if (durationMs === undefined && input.type === 'WARN' && config.warnExpiryDays) {
    durationMs = config.warnExpiryDays * DAY_MS;
  }
  const expiresAt = durationMs ? new Date(now.getTime() + durationMs) : null;
  const lasting = LASTING.has(input.type) || (input.type === 'ROLE' && expiresAt !== null);
  const status: SanctionStatus = lasting ? 'ACTIVE' : 'DONE';

  const sanction = await ctx.prisma.$transaction(async (tx) => {
    const caseNumber = await nextCaseNumber(tx, ctx.guildId);
    const created = await tx.sanction.create({
      data: {
        guildId: ctx.guildId,
        caseNumber,
        type: input.type,
        status,
        targetId: input.targetId,
        moderatorId: input.moderatorId,
        reason: input.reason ?? null,
        source: input.source,
        durationSeconds: durationMs ? Math.round(durationMs / 1000) : null,
        expiresAt,
        caseId: input.caseId ?? null,
        meta: (input.meta ?? undefined) as Prisma.InputJsonValue | undefined,
        createdAt: now,
      },
    });
    await tx.sanctionEvent.create({
      data: {
        sanctionId: created.id,
        guildId: ctx.guildId,
        action: 'created',
        actorId: input.moderatorId,
        after: { type: input.type, status, reason: input.reason ?? null },
        createdAt: now,
      },
    });
    return created;
  });

  if (status === 'ACTIVE' && expiresAt) {
    await schedule(ctx, {
      type: 'sanction.expire',
      runAt: expiresAt,
      payload: { sanctionId: sanction.id },
      dedupeKey: `sanction.expire:${sanction.id}`,
    });
  }
  await ctx.bus.emit({
    type: 'sanction.created',
    guildId: ctx.guildId,
    at: now,
    data: {
      sanctionId: sanction.id,
      caseNumber: sanction.caseNumber,
      type: sanction.type,
      targetId: sanction.targetId,
      moderatorId: sanction.moderatorId,
    },
  });
  await onSanctionCreated(ctx, sanction); // alertes / annotation seulement, jamais bloquant
  return sanction;
}

export interface CreateSanctionInput {
  targetId: string;
  type: SanctionType;
  reason?: string;
  durationMs?: number;
  caseId?: string;
}

/** Création manuelle d'une sanction (enregistrement seul, sans action Discord) avec contrôle de permission. */
export async function createSanction(ctx: ServiceContext, actor: Actor, input: CreateSanctionInput): Promise<Sanction> {
  await requirePermission(ctx, actor, SANCTION_PERMISSION[input.type], { targetId: input.targetId });
  const sanction = await recordSanction(ctx, {
    ...input,
    moderatorId: actor.discordUserId,
    source: actor.source,
  });
  await audit(ctx, { actor, action: 'sanction.create', targetId: input.targetId, after: { id: sanction.id, type: input.type } });
  return sanction;
}

async function setStatus(
  ctx: ServiceContext,
  sanction: Sanction,
  status: SanctionStatus,
  action: string,
  actorId: string,
  extra: Prisma.SanctionUpdateInput = {},
): Promise<Sanction> {
  const now = ctx.now();
  const [updated] = await ctx.prisma.$transaction([
    ctx.prisma.sanction.update({ where: { id: sanction.id }, data: { status, ...extra } }),
    ctx.prisma.sanctionEvent.create({
      data: {
        sanctionId: sanction.id,
        guildId: ctx.guildId,
        action,
        actorId,
        before: { status: sanction.status },
        after: { status },
        createdAt: now,
      },
    }),
  ]);
  return updated;
}

/** Annule les effets Discord d'une sanction active, lorsqu'ils existent encore. */
async function undoOnDiscord(ctx: ServiceContext, sanction: Sanction): Promise<void> {
  const { gateway } = ctx;
  switch (sanction.type) {
    case 'BAN':
      if (await gateway.isBanned(sanction.targetId)) await gateway.unbanMember(sanction.targetId, 'Sanction terminée');
      return;
    case 'TIMEOUT':
      if (await gateway.getMember(sanction.targetId)) await gateway.timeoutMember(sanction.targetId, null, 'Sanction terminée');
      return;
    case 'ROLE': {
      const roleId = (sanction.meta as { roleId?: string } | null)?.roleId;
      if (roleId && (await gateway.getMember(sanction.targetId))) await gateway.removeRole(sanction.targetId, roleId, 'Sanction terminée');
      return;
    }
    default:
      return;
  }
}

export async function revertSanction(ctx: ServiceContext, actor: Actor, id: string, reason?: string): Promise<Sanction> {
  await requirePermission(ctx, actor, 'sanction.revert');
  const sanction = await ctx.prisma.sanction.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!sanction) throw new NotFoundError('Sanction introuvable.');
  if (!REVERTIBLE.has(sanction.type)) {
    throw new ValidationError('Ce type de sanction ne peut pas être annulé (action définitive).');
  }
  if (sanction.status !== 'ACTIVE') throw new ValidationError('Cette sanction n’est plus active.');

  await undoOnDiscord(ctx, sanction);
  const updated = await setStatus(ctx, sanction, 'REVERTED', 'reverted', actor.discordUserId, {
    revertedBy: actor.discordUserId,
    revertedAt: ctx.now(),
  });
  await audit(ctx, { actor, action: 'sanction.revert', targetId: sanction.targetId, meta: { id, reason } });
  await ctx.bus.emit({
    type: 'sanction.reverted',
    guildId: ctx.guildId,
    at: ctx.now(),
    data: { sanctionId: id, caseNumber: sanction.caseNumber, by: actor.discordUserId },
  });
  return updated;
}

/** Fin naturelle d'une sanction (tâche planifiée) : lève les effets Discord et passe à EXPIRED. */
export async function expireSanction(ctx: ServiceContext, id: string): Promise<void> {
  const sanction = await ctx.prisma.sanction.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!sanction || sanction.status !== 'ACTIVE') return;
  if (sanction.expiresAt && sanction.expiresAt > ctx.now()) return;
  await undoOnDiscord(ctx, sanction);
  await setStatus(ctx, sanction, 'EXPIRED', 'expired', 'system');
}

export function registerSanctionJobs(registry: JobRegistry): void {
  registry.register('sanction.expire', (ctx, payload) => expireSanction(ctx, (payload as { sanctionId: string }).sanctionId));
}

/** Seuil d'avertissements atteint exactement par le nombre d'avertissements actifs du membre (null sinon). */
export async function findTriggeredThreshold(ctx: ServiceContext, targetId: string): Promise<WarnThreshold | null> {
  const config = await loadModerationConfig(ctx);
  if (config.warnThresholds.length === 0) return null;
  const active = await ctx.prisma.sanction.count({
    where: { guildId: ctx.guildId, targetId, type: 'WARN', status: 'ACTIVE' },
  });
  return config.warnThresholds.find((t) => t.count === active) ?? null;
}

export interface SanctionFilter {
  targetId?: string;
  targetQuery?: string;
  moderatorId?: string;
  moderatorQuery?: string;
  type?: SanctionType;
  status?: SanctionStatus;
  reason?: string;
  from?: Date;
  to?: Date;
  caseId?: string;
}

export interface PageRequest {
  page: number;
  pageSize: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

async function idsMatching(ctx: ServiceContext, query: string): Promise<string[]> {
  const profiles = await ctx.prisma.memberProfile.findMany({
    where: {
      guildId: ctx.guildId,
      OR: [
        { username: { contains: query, mode: 'insensitive' } },
        { displayName: { contains: query, mode: 'insensitive' } },
        { userId: query },
      ],
    },
    select: { userId: true },
    take: 200,
  });
  return [...new Set([query, ...profiles.map((p) => p.userId)])];
}

export async function listSanctions(
  ctx: ServiceContext,
  actor: Actor,
  filter: SanctionFilter,
  paging: PageRequest,
): Promise<Page<Sanction>> {
  await requirePermission(ctx, actor, 'sanction.view');
  const pageSize = Math.min(Math.max(paging.pageSize, 1), 100);
  const page = Math.max(paging.page, 0);

  const where: Prisma.SanctionWhereInput = { guildId: ctx.guildId };
  if (filter.targetId) where.targetId = filter.targetId;
  else if (filter.targetQuery) where.targetId = { in: await idsMatching(ctx, filter.targetQuery) };
  if (filter.moderatorId) where.moderatorId = filter.moderatorId;
  else if (filter.moderatorQuery) where.moderatorId = { in: await idsMatching(ctx, filter.moderatorQuery) };
  if (filter.type) where.type = filter.type;
  if (filter.status) where.status = filter.status;
  if (filter.caseId) where.caseId = filter.caseId;
  if (filter.reason) where.reason = { contains: filter.reason, mode: 'insensitive' };
  if (filter.from || filter.to) where.createdAt = { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) };

  const [items, total] = await Promise.all([
    ctx.prisma.sanction.findMany({ where, orderBy: { caseNumber: 'desc' }, skip: page * pageSize, take: pageSize }),
    ctx.prisma.sanction.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export async function getSanctionHistory(ctx: ServiceContext, actor: Actor, id: string) {
  await requirePermission(ctx, actor, 'sanction.view');
  const sanction = await ctx.prisma.sanction.findFirst({ where: { id, guildId: ctx.guildId }, include: { events: { orderBy: { createdAt: 'asc' } } } });
  if (!sanction) throw new NotFoundError('Sanction introuvable.');
  return sanction;
}

/** Clôt (REVERTED) les sanctions actives d'un type pour un membre, sans effet Discord (déjà fait par l'appelant). */
export async function closeActiveSanctions(
  ctx: ServiceContext,
  targetId: string,
  type: SanctionType,
  actorId: string,
): Promise<number> {
  const active = await ctx.prisma.sanction.findMany({ where: { guildId: ctx.guildId, targetId, type, status: 'ACTIVE' } });
  for (const s of active) {
    await setStatus(ctx, s, 'REVERTED', 'reverted', actorId, { revertedBy: actorId, revertedAt: ctx.now() });
  }
  return active.length;
}

/** Retrouve une sanction par son numéro de cas (commandes Discord : « /moderation unwarn cas:12 »). */
export async function getSanctionByCase(ctx: ServiceContext, actor: Actor, caseNumber: number): Promise<Sanction> {
  await requirePermission(ctx, actor, 'sanction.view');
  const found = await ctx.prisma.sanction.findFirst({ where: { guildId: ctx.guildId, caseNumber } });
  if (!found) throw new NotFoundError(`Cas n°${caseNumber} introuvable.`);
  return found;
}
