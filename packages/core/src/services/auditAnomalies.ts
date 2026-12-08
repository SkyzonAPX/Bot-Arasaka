import type { ServiceContext } from '../context';

export interface AuditAnomaly {
  kind: 'staff_spike' | 'denied_burst';
  actorId: string;
  /** Texte prêt à afficher. */
  summary: string;
  count: number;
  /** Dernière action concernée (sert à savoir si l'anomalie est postérieure à la dernière consultation). */
  lastAt: Date;
  /** Moyenne quotidienne habituelle (pour `staff_spike`). */
  baseline?: number;
}

const DAY = 86_400_000;
const BASELINE_DAYS = 28;
export const SPIKE_MIN_COUNT = 10;
export const SPIKE_FACTOR = 3;
export const DENIED_MIN_COUNT = 5;

/** Règle de détection d'un pic : assez d'actions ET au moins `SPIKE_FACTOR` fois la moyenne quotidienne habituelle (plancher 1). */
export function isSpike(count: number, dailyAverage: number): boolean {
  return count >= SPIKE_MIN_COUNT && count >= SPIKE_FACTOR * Math.max(1, dailyAverage);
}

/**
 * Opérations inhabituelles des dernières 24 h, calculées dans la base :
 *  - un membre du staff dont le nombre d'actions de modération dépasse nettement son rythme des 28 jours précédents ;
 *  - un membre qui accumule les refus de permission (tentatives d'actions non autorisées).
 * Lecture seule ; l'appelant vérifie les permissions (audit.read).
 */
export async function detectAuditAnomalies(ctx: ServiceContext): Promise<AuditAnomaly[]> {
  const now = ctx.now();
  const dayAgo = new Date(now.getTime() - DAY);
  const baselineFrom = new Date(dayAgo.getTime() - BASELINE_DAYS * DAY);
  const g = ctx.guildId;

  const [recent, past, denied] = await Promise.all([
    ctx.prisma.auditLog.groupBy({
      by: ['actorId'],
      where: { guildId: g, outcome: 'success', source: { in: ['dashboard', 'discord'] }, action: { startsWith: 'moderation.' }, createdAt: { gte: dayAgo, lte: now } },
      _count: { _all: true },
      _max: { createdAt: true },
    }),
    ctx.prisma.auditLog.groupBy({
      by: ['actorId'],
      where: { guildId: g, outcome: 'success', source: { in: ['dashboard', 'discord'] }, action: { startsWith: 'moderation.' }, createdAt: { gte: baselineFrom, lt: dayAgo } },
      _count: { _all: true },
    }),
    ctx.prisma.auditLog.groupBy({
      by: ['actorId'],
      where: { guildId: g, action: 'permission.denied', createdAt: { gte: dayAgo, lte: now } },
      _count: { _all: true },
      _max: { createdAt: true },
    }),
  ]);

  const pastByActor = new Map(past.map((r) => [r.actorId, r._count._all]));
  const out: AuditAnomaly[] = [];
  for (const r of recent) {
    const baseline = Math.round(((pastByActor.get(r.actorId) ?? 0) / BASELINE_DAYS) * 10) / 10;
    if (isSpike(r._count._all, baseline)) {
      out.push({ kind: 'staff_spike', actorId: r.actorId, count: r._count._all, lastAt: r._max.createdAt ?? now, baseline, summary: `<@${r.actorId}> a effectué ${r._count._all} actions de modération en 24 h (habituellement ~${baseline} par jour).` });
    }
  }
  for (const r of denied) {
    if (r._count._all >= DENIED_MIN_COUNT) {
      out.push({ kind: 'denied_burst', actorId: r.actorId, count: r._count._all, lastAt: r._max.createdAt ?? now, summary: `<@${r.actorId}> a essuyé ${r._count._all} refus de permission en 24 h.` });
    }
  }
  return out.sort((a, b) => b.count - a.count);
}
