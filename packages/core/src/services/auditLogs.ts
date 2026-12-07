import { Prisma } from '@prisma/client';
import { auditCode, type AuditOrigin } from '@arasaka/shared';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';
import { csvCell } from './logging';
import { recordSensitiveRead } from './memberProfile';

export const AUDIT_EXPORT_LIMIT = 10_000;

export interface AuditFilter {
  q?: string | undefined;
  actorId?: string | undefined;
  targetId?: string | undefined;
  action?: string | undefined;
  origin?: AuditOrigin | undefined;
  outcome?: 'success' | 'denied' | 'failed' | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  correlationId?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export interface AuditRow {
  id: string;
  at: Date;
  actorId: string;
  targetId: string | null;
  action: string;
  code: string;
  source: string;
  outcome: string;
  reason: string | null;
  oldValue: unknown;
  newValue: unknown;
  correlationId: string | null;
  commandId: string | null;
  meta: unknown;
  ip?: string | null | undefined;
  userAgent?: string | null | undefined;
}

type DbAudit = Prisma.AuditLogGetPayload<Record<string, never>>;

const encode = (r: { createdAt: Date; id: string }) => Buffer.from(`${r.createdAt.toISOString()}|${r.id}`).toString('base64url');
function decode(raw: string): { at: Date; id: string } {
  const [iso, ...rest] = Buffer.from(raw, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || rest.length === 0) throw new ValidationError('Curseur de pagination invalide.');
  return { at, id: rest.join('|') };
}

async function scope(ctx: ServiceContext, actor: Actor, f: AuditFilter): Promise<{ where: Prisma.AuditLogWhereInput; full: boolean }> {
  await requirePermission(ctx, actor, 'audit.read');
  const grants = await ctx.grantsFor(actor);
  const full = grants.has('audit.export');
  const and: Prisma.AuditLogWhereInput[] = [{ guildId: ctx.guildId }];
  // Sans audit.export (donc en dessous de « responsable modération »), on ne voit que ses propres actions.
  if (!full) and.push({ actorId: actor.discordUserId });
  if (f.actorId) and.push({ actorId: f.actorId });
  if (f.targetId) and.push({ targetId: f.targetId });
  if (f.action) and.push({ action: { startsWith: f.action } });
  if (f.origin) and.push({ source: f.origin });
  if (f.outcome) and.push({ outcome: f.outcome });
  if (f.correlationId) and.push({ correlationId: f.correlationId });
  if (f.from || f.to) and.push({ createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } });
  const q = f.q?.trim();
  if (q) {
    and.push({ OR: [
      { id: q }, { actorId: q }, { targetId: q }, { correlationId: q }, { commandId: q },
      { action: { contains: q, mode: 'insensitive' } }, { reason: { contains: q, mode: 'insensitive' } },
    ] });
  }
  return { where: { AND: and }, full };
}

function toRow(r: DbAudit, showTech: boolean): AuditRow {
  return {
    id: r.id, at: r.createdAt, actorId: r.actorId, targetId: r.targetId, action: r.action, code: auditCode(r.action), source: r.source,
    outcome: r.outcome, reason: r.reason, oldValue: r.oldValue ?? r.before, newValue: r.newValue ?? r.after, correlationId: r.correlationId, commandId: r.commandId, meta: r.meta,
    ...(showTech ? { ip: r.ip, userAgent: r.userAgent } : {}),
  };
}

export async function searchAudit(ctx: ServiceContext, actor: Actor, f: AuditFilter = {}): Promise<{ items: AuditRow[]; nextCursor: string | null }> {
  const { where } = await scope(ctx, actor, f);
  const showTech = (await ctx.grantsFor(actor)).has('audit.settings');
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
  const c = f.cursor ? decode(f.cursor) : undefined;
  const rows = await ctx.prisma.auditLog.findMany({
    where: c ? { AND: [where, { OR: [{ createdAt: { lt: c.at } }, { createdAt: c.at, id: { lt: c.id } }] }] } : where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return { items: page.map((r) => toRow(r, showTech)), nextCursor: rows.length > limit && last ? encode(last) : null };
}

export async function getAuditEntry(ctx: ServiceContext, actor: Actor, id: string): Promise<AuditRow> {
  const { where } = await scope(ctx, actor, {});
  const row = await ctx.prisma.auditLog.findFirst({ where: { AND: [where, { id }] } });
  if (!row) throw new NotFoundError('Entrée d’audit introuvable.');
  await recordSensitiveRead(ctx, actor, { kind: 'audit', targetId: row.targetId ?? undefined });
  return toRow(row, (await ctx.grantsFor(actor)).has('audit.settings'));
}

export async function exportAudit(
  ctx: ServiceContext,
  actor: Actor,
  f: AuditFilter,
  format: 'csv' | 'json',
): Promise<{ contentType: string; filename: string; body: string }> {
  await requirePermission(ctx, actor, 'audit.export');
  const { where } = await scope(ctx, actor, f);
  const showTech = (await ctx.grantsFor(actor)).has('audit.settings');
  const rows = (await ctx.prisma.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: AUDIT_EXPORT_LIMIT })).map((r) => toRow(r, showTech));
  await audit(ctx, { actor, action: 'audit.export', meta: { format, rows: rows.length, filter: { ...f, cursor: undefined } } });
  const stamp = ctx.now().toISOString().slice(0, 10);
  if (format === 'json') return { contentType: 'application/json', filename: `audit-${stamp}.json`, body: JSON.stringify(rows, null, 2) };
  const head = ['id', 'date', 'acteur', 'cible', 'action', 'code', 'origine', 'resultat', 'motif', 'ancienne_valeur', 'nouvelle_valeur', 'correlation', 'commande', ...(showTech ? ['ip'] : [])];
  const lines = rows.map((r) =>
    [r.id, r.at.toISOString(), r.actorId, r.targetId, r.action, r.code, r.source, r.outcome, r.reason, r.oldValue, r.newValue, r.correlationId, r.commandId, ...(showTech ? [r.ip] : [])].map(csvCell).join(','),
  );
  return { contentType: 'text/csv; charset=utf-8', filename: `audit-${stamp}.csv`, body: `${head.join(',')}\n${lines.join('\n')}\n` };
}
