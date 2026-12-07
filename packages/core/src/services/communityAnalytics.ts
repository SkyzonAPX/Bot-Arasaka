import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';
import { requirePermission } from './audit';
import type { DateRange } from './memberAnalytics';

const DAY = 86_400_000;
const MAX_RANGE_DAYS = 400;

export interface CommunityPeriod {
  messages: number;
  activeMembers: number;
  joins: number;
  leaves: number;
  sanctions: number;
  voiceHours: number;
}

export interface CommunityAnalytics {
  range: { from: Date; to: Date };
  current: CommunityPeriod;
  /** Période précédente de même durée, immédiatement avant `from`. */
  previous: CommunityPeriod;
  messagesByDay: { day: string; count: number }[];
  members: { day: string; memberCount: number }[];
  byHour: number[];
  byWeekday: number[];
  topChannels: { channelId: string; count: number }[];
  /** Heure (0–23, UTC) et jour (0 = dimanche) les plus actifs ; null sans activité. */
  peak: { hour: number; weekday: number } | null;
  note: string;
}

export const COMMUNITY_NOTE = 'Compteurs agrégés (aucun contenu de message). Les heures et jours sont en UTC.';

/** Variation en pourcentage ; null si la base de comparaison est nulle. */
export function changePct(current: number, previous: number): number | null {
  return previous === 0 ? null : Math.round(((current - previous) / previous) * 100);
}

async function period(ctx: ServiceContext, r: DateRange): Promise<CommunityPeriod> {
  const g = ctx.guildId;
  const [msg, snaps, sanctions, voice] = await Promise.all([
    ctx.prisma.$queryRaw<{ total: bigint | null; active: bigint }[]>`SELECT SUM("count") AS total, COUNT(DISTINCT "userId") AS active FROM "MessageHourly" WHERE "guildId"=${g} AND "hour" >= ${r.from} AND "hour" < ${r.to}`,
    ctx.prisma.memberSnapshot.aggregate({ where: { guildId: g, at: { gte: r.from, lt: r.to } }, _sum: { joins: true, leaves: true } }),
    ctx.prisma.sanction.count({ where: { guildId: g, createdAt: { gte: r.from, lt: r.to } } }),
    ctx.prisma.voiceSession.aggregate({ where: { guildId: g, startedAt: { gte: r.from, lt: r.to }, endedAt: { not: null } }, _sum: { durationSec: true } }),
  ]);
  return {
    messages: Number(msg[0]?.total ?? 0),
    activeMembers: Number(msg[0]?.active ?? 0),
    joins: snaps._sum.joins ?? 0,
    leaves: snaps._sum.leaves ?? 0,
    sanctions,
    voiceHours: Math.round(((voice._sum.durationSec ?? 0) / 3600) * 10) / 10,
  };
}

export async function communityAnalytics(ctx: ServiceContext, actor: Actor, range: DateRange): Promise<CommunityAnalytics> {
  await requirePermission(ctx, actor, 'activity.read');
  if (!(range.from < range.to)) throw new ValidationError('La période est invalide.');
  const span = range.to.getTime() - range.from.getTime();
  if (span / DAY > MAX_RANGE_DAYS) throw new ValidationError(`La période ne peut pas dépasser ${MAX_RANGE_DAYS} jours.`);
  const prev: DateRange = { from: new Date(range.from.getTime() - span), to: range.from };
  const g = ctx.guildId;

  const [current, previous, days, hours, wdays, channels, snaps] = await Promise.all([
    period(ctx, range),
    period(ctx, prev),
    ctx.prisma.$queryRaw<{ day: Date; count: bigint }[]>`SELECT date_trunc('day', "hour") AS day, SUM("count") AS count FROM "MessageHourly" WHERE "guildId"=${g} AND "hour" >= ${range.from} AND "hour" < ${range.to} GROUP BY 1 ORDER BY 1`,
    ctx.prisma.$queryRaw<{ h: number; count: bigint }[]>`SELECT EXTRACT(HOUR FROM "hour")::int AS h, SUM("count") AS count FROM "MessageHourly" WHERE "guildId"=${g} AND "hour" >= ${range.from} AND "hour" < ${range.to} GROUP BY 1`,
    ctx.prisma.$queryRaw<{ d: number; count: bigint }[]>`SELECT EXTRACT(DOW FROM "hour")::int AS d, SUM("count") AS count FROM "MessageHourly" WHERE "guildId"=${g} AND "hour" >= ${range.from} AND "hour" < ${range.to} GROUP BY 1`,
    ctx.prisma.$queryRaw<{ channelId: string; count: bigint }[]>`SELECT "channelId", SUM("count") AS count FROM "MessageHourly" WHERE "guildId"=${g} AND "hour" >= ${range.from} AND "hour" < ${range.to} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    ctx.prisma.memberSnapshot.findMany({ where: { guildId: g, at: { gte: range.from, lt: range.to } }, orderBy: { at: 'asc' }, select: { at: true, memberCount: true } }),
  ]);

  const byHour = Array<number>(24).fill(0);
  for (const h of hours) byHour[h.h] = Number(h.count);
  const byWeekday = Array<number>(7).fill(0);
  for (const d of wdays) byWeekday[d.d] = Number(d.count);
  const maxOf = (a: number[]) => a.indexOf(Math.max(...a));
  const lastPerDay = new Map<string, number>();
  for (const s of snaps) lastPerDay.set(s.at.toISOString().slice(0, 10), s.memberCount);

  return {
    range,
    current,
    previous,
    messagesByDay: days.map((d) => ({ day: d.day.toISOString().slice(0, 10), count: Number(d.count) })),
    members: [...lastPerDay].map(([day, memberCount]) => ({ day, memberCount })),
    byHour,
    byWeekday,
    topChannels: channels.map((c) => ({ channelId: c.channelId, count: Number(c.count) })),
    peak: current.messages > 0 ? { hour: maxOf(byHour), weekday: maxOf(byWeekday) } : null,
    note: COMMUNITY_NOTE,
  };
}
