import type { Prisma } from '@prisma/client';
import { LOG_CATEGORIES, LOG_CATEGORY_LABELS, type LogCategory } from '@arasaka/shared';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';
import { audit, requirePermission } from './audit';
import { loadModuleConfig } from './config';
import type { Page } from './sanctions';

export interface RecordLogInput {
  category: LogCategory;
  actorId?: string | undefined;
  targetId?: string | undefined;
  summary: string;
  data?: Record<string, unknown> | undefined;
}

/** Catégories dont `data` contient du contenu de message. */
const CONTENT_CATEGORIES: ReadonlySet<LogCategory> = new Set(['message_delete', 'message_edit']);

/** Écrit une entrée de journal et la publie dans le salon configuré pour la catégorie (échec d'envoi : base seulement). */
export async function recordLog(ctx: ServiceContext, input: RecordLogInput): Promise<void> {
  const cfg = await loadModuleConfig(ctx, 'logging');
  if (!cfg.enabled) return;
  await ctx.prisma.logEntry.create({
    data: {
      guildId: ctx.guildId,
      category: input.category,
      actorId: input.actorId ?? null,
      targetId: input.targetId ?? null,
      summary: input.summary.slice(0, 500),
      data: (input.data ?? {}) as Prisma.InputJsonObject,
      createdAt: ctx.now(),
    },
  });
  const channelId = cfg.channels[input.category];
  if (!channelId) return;
  try {
    await ctx.gateway.sendMessage(channelId, {
      embeds: [
        {
          title: LOG_CATEGORY_LABELS[input.category],
          description: input.summary.slice(0, 1500),
          color: 0xc8102e,
          timestamp: ctx.now().toISOString(),
          ...(input.targetId || input.actorId
            ? { footer: { text: [input.actorId && `Auteur ${input.actorId}`, input.targetId && `Cible ${input.targetId}`].filter(Boolean).join(' · ') } }
            : {}),
        },
      ],
    });
  } catch (error) {
    ctx.logger.warn({ err: error, category: input.category }, 'envoi du journal dans le salon impossible');
  }
}

// ---------- messages ----------

export interface MessageSnapshot {
  messageId: string;
  channelId: string;
  authorId: string;
  content: string;
  isBot?: boolean;
}

async function messagesEnabled(ctx: ServiceContext, channelId: string): Promise<boolean> {
  const cfg = await loadModuleConfig(ctx, 'logging');
  return cfg.enabled && cfg.logMessages && !cfg.ignoredChannelIds.includes(channelId);
}

/** Conserve un message envoyé. Sans effet si le module est désactivé ou le salon exempté. */
/** Les salons de tickets sont privés : leur contenu n'est jamais copié dans le journal des messages. */
async function isTicketChannel(ctx: ServiceContext, channelId: string): Promise<boolean> {
  return (await ctx.prisma.ticket.count({ where: { guildId: ctx.guildId, channelId, status: 'open' } })) > 0;
}

export async function recordMessageCreate(ctx: ServiceContext, msg: MessageSnapshot): Promise<void> {
  if (msg.isBot || !msg.content || !(await messagesEnabled(ctx, msg.channelId)) || (await isTicketChannel(ctx, msg.channelId))) return;
  await ctx.prisma.messageLog.upsert({
    where: { guildId_messageId: { guildId: ctx.guildId, messageId: msg.messageId } },
    create: { guildId: ctx.guildId, messageId: msg.messageId, channelId: msg.channelId, authorId: msg.authorId, content: msg.content, createdAt: ctx.now() },
    update: {},
  });
}

export async function recordMessageEdit(ctx: ServiceContext, msg: MessageSnapshot): Promise<void> {
  if (msg.isBot || !(await messagesEnabled(ctx, msg.channelId))) return;
  const existing = await ctx.prisma.messageLog.findUnique({ where: { guildId_messageId: { guildId: ctx.guildId, messageId: msg.messageId } } });
  if (!existing || existing.content === msg.content) return;
  const edits = [...(existing.edits as { at: string; content: string }[]), { at: ctx.now().toISOString(), content: existing.content }].slice(-20);
  await ctx.prisma.messageLog.update({ where: { id: existing.id }, data: { content: msg.content, edits } });
  await recordLog(ctx, {
    category: 'message_edit',
    actorId: msg.authorId,
    summary: `Message modifié dans <#${msg.channelId}>`,
    data: { messageId: msg.messageId, channelId: msg.channelId, before: existing.content, after: msg.content },
  });
}

export async function recordMessageDelete(ctx: ServiceContext, input: { messageId: string; channelId: string }): Promise<void> {
  if (!(await messagesEnabled(ctx, input.channelId))) return;
  const existing = await ctx.prisma.messageLog.findUnique({ where: { guildId_messageId: { guildId: ctx.guildId, messageId: input.messageId } } });
  if (!existing || existing.deletedAt) return;
  await ctx.prisma.messageLog.update({ where: { id: existing.id }, data: { deletedAt: ctx.now() } });
  await recordLog(ctx, {
    category: 'message_delete',
    actorId: existing.authorId,
    summary: `Message supprimé dans <#${existing.channelId}>`,
    data: { messageId: existing.messageId, channelId: existing.channelId, content: existing.content },
  });
}

// ---------- abonnements au bus (sanctions, arrivées, départs) ----------

const SANCTION_CATEGORY: Record<string, LogCategory> = {
  BAN: 'ban',
  SOFTBAN: 'ban',
  UNBAN: 'unban',
  TIMEOUT: 'timeout',
  WARN: 'warn',
};

/** Journalise automatiquement les événements applicatifs. À appeler une fois au démarrage. */
export function registerLogSubscribers(ctx: ServiceContext): () => void {
  const guard = (promise: Promise<void>) => void promise.catch((error: unknown) => ctx.logger.error({ err: error }, 'journalisation en échec'));
  const offs = [
    ctx.bus.on('sanction.created', (e) => {
      const category = SANCTION_CATEGORY[e.data.type] ?? 'moderator_action';
      guard(
        recordLog(ctx, {
          category,
          actorId: e.data.moderatorId,
          targetId: e.data.targetId,
          summary: `${e.data.type} — cas n°${e.data.caseNumber} sur <@${e.data.targetId}> par <@${e.data.moderatorId}>`,
          data: { sanctionId: e.data.sanctionId, caseNumber: e.data.caseNumber, type: e.data.type },
        }),
      );
    }),
    ctx.bus.on('member.joined', (e) => guard(recordLog(ctx, { category: 'member_join', targetId: e.data.userId, summary: `${e.data.username} a rejoint le serveur` }))),
    ctx.bus.on('member.left', (e) => guard(recordLog(ctx, { category: 'member_leave', targetId: e.data.userId, summary: `${e.data.username} a quitté le serveur` }))),
  ];
  return () => offs.forEach((off) => off());
}

// ---------- consultation et export ----------

export interface LogFilter {
  category?: LogCategory | undefined;
  actorId?: string | undefined;
  targetId?: string | undefined;
  q?: string | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
}

export interface LogRow {
  id: string;
  category: string;
  actorId: string | null;
  targetId: string | null;
  summary: string;
  data: unknown;
  createdAt: Date;
}

function where(ctx: ServiceContext, filter: LogFilter): Prisma.LogEntryWhereInput {
  if (filter.category && !LOG_CATEGORIES.includes(filter.category)) throw new ValidationError('Catégorie inconnue.');
  const w: Prisma.LogEntryWhereInput = { guildId: ctx.guildId };
  if (filter.category) w.category = filter.category;
  if (filter.actorId) w.actorId = filter.actorId;
  if (filter.targetId) w.targetId = filter.targetId;
  if (filter.q) w.summary = { contains: filter.q, mode: 'insensitive' };
  if (filter.from || filter.to) w.createdAt = { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) };
  return w;
}

function hideContent(row: LogRow): LogRow {
  return CONTENT_CATEGORIES.has(row.category as LogCategory) ? { ...row, data: {}, summary: row.summary } : row;
}

export async function searchLogs(ctx: ServiceContext, actor: Actor, filter: LogFilter, paging: { page: number; pageSize: number }): Promise<Page<LogRow>> {
  await requirePermission(ctx, actor, 'log.read');
  const pageSize = Math.min(Math.max(paging.pageSize, 1), 100);
  const page = Math.max(paging.page, 0);
  const w = where(ctx, filter);
  const [items, total] = await Promise.all([
    ctx.prisma.logEntry.findMany({ where: w, orderBy: { createdAt: 'desc' }, skip: page * pageSize, take: pageSize }),
    ctx.prisma.logEntry.count({ where: w }),
  ]);
  return { items, total, page, pageSize };
}

/** Neutralise l'injection de formules tableur (=, +, -, @, tabulation, retour chariot en tête de cellule). */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const EXPORT_LIMIT = 10_000;

export async function exportLogs(
  ctx: ServiceContext,
  actor: Actor,
  filter: LogFilter,
  format: 'csv' | 'json',
): Promise<{ contentType: string; filename: string; body: string }> {
  await requirePermission(ctx, actor, 'log.export');
  const canReadContent = (await ctx.grantsFor(actor)).has('log.read');
  const rows = await ctx.prisma.logEntry.findMany({ where: where(ctx, filter), orderBy: { createdAt: 'desc' }, take: EXPORT_LIMIT });
  // Sans log.read, le contenu des messages n'est jamais exporté.
  const safe = rows.map((r) => (canReadContent ? r : hideContent(r)));
  await audit(ctx, { actor, action: 'logs.export', meta: { format, rows: safe.length, filter } });

  const stamp = ctx.now().toISOString().slice(0, 10);
  if (format === 'json') {
    return { contentType: 'application/json', filename: `logs-${stamp}.json`, body: JSON.stringify(safe, null, 2) };
  }
  const header = ['date', 'categorie', 'auteur', 'cible', 'resume', 'donnees'];
  const lines = safe.map((r) =>
    [r.createdAt.toISOString(), r.category, r.actorId, r.targetId, r.summary, canReadContent || !CONTENT_CATEGORIES.has(r.category as LogCategory) ? r.data : ''].map(csvCell).join(','),
  );
  return { contentType: 'text/csv; charset=utf-8', filename: `logs-${stamp}.csv`, body: `${header.join(',')}\n${lines.join('\n')}\n` };
}
