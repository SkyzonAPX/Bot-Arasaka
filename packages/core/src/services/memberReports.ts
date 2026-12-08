import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';

export const REPORT_MAX_PER_HOUR = 5;
export const REPORT_REASON_MAX = 300;
const HOUR = 3_600_000;

export interface CreateReportInput {
  reporterId: string;
  targetId: string;
  channelId?: string | undefined;
  messageId?: string | undefined;
  reason: string;
}

async function nextNumber(ctx: ServiceContext): Promise<number> {
  const row = await ctx.prisma.guildConfig.upsert({
    where: { guildId: ctx.guildId },
    create: { guildId: ctx.guildId, reportCounter: 1 },
    update: { reportCounter: { increment: 1 } },
    select: { reportCounter: true },
  });
  return row.reportCounter;
}

/**
 * Signalement par un membre (aucun droit de staff requis, c'est le principe). Garde-fous : pas d'auto-signalement,
 * motif obligatoire et borné, 5 signalements par heure et par membre, pas de doublon ouvert sur la même cible/le même message.
 * Aucun contenu de message n'est conservé : seulement des identifiants.
 */
export async function createReport(ctx: ServiceContext, input: CreateReportInput): Promise<{ number: number; id: string }> {
  const reason = input.reason.trim();
  if (!reason) throw new ValidationError('Indiquez le motif du signalement.');
  if (reason.length > REPORT_REASON_MAX) throw new ValidationError(`Le motif ne peut pas dépasser ${REPORT_REASON_MAX} caractères.`);
  if (input.reporterId === input.targetId) throw new ValidationError('Vous ne pouvez pas vous signaler vous-même.');
  const now = ctx.now();
  const recent = await ctx.prisma.report.count({ where: { guildId: ctx.guildId, reporterId: input.reporterId, createdAt: { gte: new Date(now.getTime() - HOUR) } } });
  if (recent >= REPORT_MAX_PER_HOUR) throw new ValidationError('Vous avez atteint la limite de signalements. Réessayez plus tard.');
  const duplicate = await ctx.prisma.report.findFirst({
    where: { guildId: ctx.guildId, reporterId: input.reporterId, targetId: input.targetId, messageId: input.messageId ?? null, status: 'open' },
    select: { id: true },
  });
  if (duplicate) throw new ValidationError('Vous avez déjà signalé cet élément : l’équipe l’examinera.');
  const number = await nextNumber(ctx);
  const row = await ctx.prisma.report.create({
    data: { guildId: ctx.guildId, number, reporterId: input.reporterId, targetId: input.targetId, channelId: input.channelId ?? null, messageId: input.messageId ?? null, reason, createdAt: now },
  });
  await audit(ctx, { actor: { source: 'discord', discordUserId: input.reporterId }, action: 'report.create', targetId: input.targetId, meta: { number } });
  await ctx.bus.emit({ type: 'report.updated', guildId: ctx.guildId, at: now, data: { reportId: row.id, status: 'open' } });
  return { number, id: row.id };
}

export async function listReports(ctx: ServiceContext, actor: Actor, filter: { status?: 'open' | 'handled' | 'dismissed' | undefined } = {}) {
  await requirePermission(ctx, actor, 'sanction.view');
  return ctx.prisma.report.findMany({
    where: { guildId: ctx.guildId, ...(filter.status ? { status: filter.status } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
}

/** Clôture un signalement ouvert (traité ou classé). Une décision de modération reste une sanction distincte. */
export async function resolveReport(ctx: ServiceContext, actor: Actor, reportId: string, input: { status: 'handled' | 'dismissed'; resolution?: string | undefined }): Promise<void> {
  await requirePermission(ctx, actor, 'member.warn');
  const resolution = input.resolution?.trim().slice(0, 500) || null;
  const res = await ctx.prisma.report.updateMany({
    where: { id: reportId, guildId: ctx.guildId, status: 'open' },
    data: { status: input.status, handledBy: actor.discordUserId, handledAt: ctx.now(), resolution },
  });
  if (res.count === 0) throw new NotFoundError('Signalement introuvable ou déjà clôturé.');
  const row = await ctx.prisma.report.findUniqueOrThrow({ where: { id: reportId }, select: { targetId: true, number: true } });
  await audit(ctx, { actor, action: 'report.resolve', targetId: row.targetId, meta: { number: row.number, status: input.status } });
  await ctx.bus.emit({ type: 'report.updated', guildId: ctx.guildId, at: ctx.now(), data: { reportId, status: input.status } });
}
