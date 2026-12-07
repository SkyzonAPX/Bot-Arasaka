import type { SanctionType } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';
import { requirePermission } from './audit';

const DAY = 86_400_000;
const MAX_ROWS = 20_000;
/** Poids d'un incident dans le score de risque. Les annulations (REVERTED) ne comptent pas. */
const WEIGHT: Partial<Record<SanctionType, number>> = { WARN: 1, TIMEOUT: 2, KICK: 3, SOFTBAN: 3, BAN: 6 };
const COUNTED = Object.keys(WEIGHT) as SanctionType[];

export interface OffenderHistory {
  warns: number;
  timeouts: number;
  kicks: number;
  bans: number;
  hasActive: boolean;
}

export interface Suggestion {
  action: 'none' | 'warn' | 'timeout' | 'kick' | 'ban' | 'review';
  label: string;
  reason: string;
}

/**
 * Barème d'escalade volontairement simple et lisible : c'est une suggestion pour le modérateur,
 * jamais une action automatique.
 */
export function suggestAction(h: OffenderHistory): Suggestion {
  if (h.bans > 0) return { action: 'review', label: 'Revoir le dossier', reason: 'Déjà banni sur la période : vérifier le dossier avant toute nouvelle décision.' };
  if (h.kicks > 0 && h.warns + h.timeouts >= 2) return { action: 'ban', label: 'Bannissement envisageable', reason: 'Exclusion récente suivie d’autres sanctions.' };
  if (h.timeouts >= 2) return { action: 'kick', label: 'Expulsion envisageable', reason: `${h.timeouts} mises en sourdine sur la période.` };
  if (h.warns >= 3 || (h.warns >= 2 && h.timeouts >= 1)) return { action: 'timeout', label: 'Mise en sourdine', reason: 'Plusieurs avertissements sans effet.' };
  if (h.warns >= 1) return { action: 'warn', label: 'Nouvel avertissement', reason: 'Premier ou deuxième incident.' };
  return { action: 'none', label: 'Aucune action', reason: 'Aucun incident sur la période.' };
}

/** Score de risque 0–100 : somme pondérée des incidents, majorée si une sanction est encore active. */
export function riskScore(h: OffenderHistory): number {
  const raw = h.warns * 1 + h.timeouts * 2 + h.kicks * 3 + h.bans * 6 + (h.hasActive ? 2 : 0);
  return Math.min(100, Math.round((raw / 12) * 100));
}

export interface RepeatOffender extends OffenderHistory {
  userId: string;
  incidents: number;
  score: number;
  lastAt: Date;
  suggestion: Suggestion;
}

export interface ModerationInsights {
  windowDays: number;
  truncated: boolean;
  totals: { incidents: number; distinctMembers: number; repeatOffenders: number };
  /** Variation du nombre d'incidents par rapport à la période précédente de même durée (null si aucune donnée avant). */
  trend: { current: number; previous: number; changePct: number | null };
  weekly: { week: string; count: number }[];
  offenders: RepeatOffender[];
  moderators: { moderatorId: string; count: number }[];
  disclaimer: string;
}

export const INSIGHTS_DISCLAIMER = 'Indicateurs calculés à partir des sanctions enregistrées. Suggestions à valider par un modérateur : aucune action n’est exécutée automatiquement.';

function weekStart(d: Date): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}

export async function moderationInsights(ctx: ServiceContext, actor: Actor, q: { days?: number | undefined; limit?: number | undefined } = {}): Promise<ModerationInsights> {
  await requirePermission(ctx, actor, 'sanction.view');
  const days = q.days ?? 90;
  if (!Number.isInteger(days) || days < 7 || days > 365) throw new ValidationError('La période doit être comprise entre 7 et 365 jours.');
  const limit = Math.min(Math.max(q.limit ?? 25, 1), 100);
  const now = ctx.now();
  const since = new Date(now.getTime() - days * DAY);
  const before = new Date(since.getTime() - days * DAY);

  const rows = await ctx.prisma.sanction.findMany({
    where: { guildId: ctx.guildId, type: { in: COUNTED }, status: { not: 'REVERTED' }, createdAt: { gte: before } },
    select: { targetId: true, moderatorId: true, type: true, status: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: MAX_ROWS + 1,
  });
  const truncated = rows.length > MAX_ROWS;
  const data = truncated ? rows.slice(0, MAX_ROWS) : rows;

  const byUser = new Map<string, RepeatOffender>();
  const mods = new Map<string, number>();
  const weeks = new Map<string, number>();
  let current = 0;
  let previous = 0;
  for (const s of data) {
    if (s.createdAt < since) { previous++; continue; }
    current++;
    weeks.set(weekStart(s.createdAt), (weeks.get(weekStart(s.createdAt)) ?? 0) + 1);
    mods.set(s.moderatorId, (mods.get(s.moderatorId) ?? 0) + 1);
    const o = byUser.get(s.targetId) ?? { userId: s.targetId, warns: 0, timeouts: 0, kicks: 0, bans: 0, hasActive: false, incidents: 0, score: 0, lastAt: s.createdAt, suggestion: { action: 'none', label: '', reason: '' } };
    byUser.set(s.targetId, o);
    o.incidents++;
    if (s.type === 'WARN') o.warns++;
    else if (s.type === 'TIMEOUT') o.timeouts++;
    else if (s.type === 'KICK' || s.type === 'SOFTBAN') o.kicks++;
    else if (s.type === 'BAN') o.bans++;
    if (s.status === 'ACTIVE') o.hasActive = true;
    if (s.createdAt > o.lastAt) o.lastAt = s.createdAt;
  }
  const all = [...byUser.values()];
  for (const o of all) { o.score = riskScore(o); o.suggestion = suggestAction(o); }
  const repeaters = all.filter((o) => o.incidents >= 2).sort((a, b) => b.score - a.score || b.lastAt.getTime() - a.lastAt.getTime());

  return {
    windowDays: days,
    truncated,
    totals: { incidents: current, distinctMembers: all.length, repeatOffenders: repeaters.length },
    trend: { current, previous, changePct: previous === 0 ? null : Math.round(((current - previous) / previous) * 100) },
    weekly: [...weeks.entries()].sort().map(([week, count]) => ({ week, count })),
    offenders: repeaters.slice(0, limit),
    moderators: [...mods.entries()].map(([moderatorId, count]) => ({ moderatorId, count })).sort((a, b) => b.count - a.count),
    disclaimer: INSIGHTS_DISCLAIMER,
  };
}
