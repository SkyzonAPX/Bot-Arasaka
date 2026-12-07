import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';
import { requirePermission } from './audit';
import type { DateRange } from './memberAnalytics';

export const STAFF_DISCLAIMER = 'Compte des actions enregistrées sur la période, pas une mesure de qualité du travail.';
/** Entrées techniques ou dérivées : jamais comptées comme des actions du staff. */
const EXCLUDED = ['permission.denied', 'sensitive.read', 'bulk.prepare', 'sanction.create', 'audit.export', 'members.export', 'logs.export', 'auth.denied'];

export interface StaffRow {
  actorId: string;
  warns: number; timeouts: number; kicks: number; bans: number; unbans: number; roleChanges: number; notes: number; adminActions: number; total: number;
  byBucket: { bucket: string; count: number }[];
}

export function periodRange(kind: 'today' | 'week' | 'month', now: Date): DateRange {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (kind === 'week') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); // lundi
  if (kind === 'month') d.setUTCDate(1);
  return { from: d, to: now };
}

function bucketOf(date: Date, bucket: 'day' | 'week'): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  if (bucket === 'week') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function kindOf(action: string): keyof Omit<StaffRow, 'actorId' | 'total' | 'byBucket'> {
  if (action === 'moderation.warn') return 'warns';
  if (action === 'moderation.timeout') return 'timeouts';
  if (action === 'moderation.kick' || action === 'moderation.softban') return 'kicks';
  if (action === 'moderation.ban') return 'bans';
  if (action === 'moderation.unban') return 'unbans';
  if (/^(moderation|member)\.role\.(add|remove)$/.test(action)) return 'roleChanges';
  if (action === 'member.note.add') return 'notes';
  return 'adminActions';
}

export async function staffActivity(
  ctx: ServiceContext,
  actor: Actor,
  q: { actorIds?: string[] | undefined; from: Date; to: Date; bucket?: 'day' | 'week' | undefined },
): Promise<{ rows: StaffRow[]; disclaimer: string }> {
  await requirePermission(ctx, actor, 'staff.stats');
  if (!(q.from < q.to)) throw new ValidationError('La période est invalide.');
  const bucket = q.bucket ?? 'day';
  const rows = await ctx.prisma.auditLog.findMany({
    where: {
      guildId: ctx.guildId, outcome: 'success', source: { in: ['dashboard', 'discord'] }, action: { notIn: EXCLUDED },
      createdAt: { gte: q.from, lte: q.to }, ...(q.actorIds ? { actorId: { in: q.actorIds } } : {}),
    },
    select: { actorId: true, action: true, createdAt: true },
  });
  const byActor = new Map<string, StaffRow>();
  const make = (actorId: string): StaffRow => ({ actorId, warns: 0, timeouts: 0, kicks: 0, bans: 0, unbans: 0, roleChanges: 0, notes: 0, adminActions: 0, total: 0, byBucket: [] });
  for (const id of q.actorIds ?? []) byActor.set(id, make(id));
  const buckets = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const row = byActor.get(r.actorId) ?? make(r.actorId);
    byActor.set(r.actorId, row);
    row[kindOf(r.action)]++;
    row.total++;
    const b = buckets.get(r.actorId) ?? new Map<string, number>();
    buckets.set(r.actorId, b);
    const key = bucketOf(r.createdAt, bucket);
    b.set(key, (b.get(key) ?? 0) + 1);
  }
  for (const [id, row] of byActor) row.byBucket = [...(buckets.get(id) ?? [])].sort().map(([b, count]) => ({ bucket: b, count }));
  return { rows: [...byActor.values()].sort((a, b) => b.total - a.total || a.actorId.localeCompare(b.actorId)), disclaimer: STAFF_DISCLAIMER };
}

/** Une ligne par modérateur demandé (zéros compris), pour comparer des périodes identiques. */
export function compareStaff(ctx: ServiceContext, actor: Actor, actorIds: string[], range: DateRange) {
  if (actorIds.length === 0) throw new ValidationError('Choisissez au moins un modérateur.');
  return staffActivity(ctx, actor, { actorIds: [...new Set(actorIds)], ...range });
}
