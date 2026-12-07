import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';
import { requirePermission } from './audit';

export interface DateRange { from: Date; to: Date }
const DAY = 86_400_000;
const MAX_RANGE_DAYS = 400;

interface PeriodStats {
  messages: { total: number; byDay: { day: string; count: number }[]; byHour: number[]; byWeekday: number[]; topChannels: { channelId: string; count: number }[] };
  voice: { sessions: number; totalSec: number; byDay: { day: string; totalSec: number }[] };
  sanctions: number;
}

function check(r: DateRange): void {
  if (!(r.from < r.to)) throw new ValidationError('La période est invalide.');
  if ((r.to.getTime() - r.from.getTime()) / DAY > MAX_RANGE_DAYS) throw new ValidationError(`La période ne peut pas dépasser ${MAX_RANGE_DAYS} jours.`);
}
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

async function period(ctx: ServiceContext, userId: string, r: DateRange): Promise<PeriodStats> {
  const g = ctx.guildId;
  const [days, hours, wdays, channels, sessions, sanctions] = await Promise.all([
    ctx.prisma.$queryRaw<{ day: Date; count: bigint }[]>`SELECT date_trunc('day', "hour") AS day, SUM("count") AS count FROM "MessageHourly" WHERE "guildId"=${g} AND "userId"=${userId} AND "hour" >= ${r.from} AND "hour" < ${r.to} GROUP BY 1 ORDER BY 1`,
    ctx.prisma.$queryRaw<{ h: number; count: bigint }[]>`SELECT EXTRACT(HOUR FROM "hour")::int AS h, SUM("count") AS count FROM "MessageHourly" WHERE "guildId"=${g} AND "userId"=${userId} AND "hour" >= ${r.from} AND "hour" < ${r.to} GROUP BY 1`,
    ctx.prisma.$queryRaw<{ d: number; count: bigint }[]>`SELECT EXTRACT(DOW FROM "hour")::int AS d, SUM("count") AS count FROM "MessageHourly" WHERE "guildId"=${g} AND "userId"=${userId} AND "hour" >= ${r.from} AND "hour" < ${r.to} GROUP BY 1`,
    ctx.prisma.$queryRaw<{ channelId: string; count: bigint }[]>`SELECT "channelId", SUM("count") AS count FROM "MessageHourly" WHERE "guildId"=${g} AND "userId"=${userId} AND "hour" >= ${r.from} AND "hour" < ${r.to} GROUP BY 1 ORDER BY 2 DESC LIMIT 5`,
    ctx.prisma.voiceSession.findMany({ where: { guildId: g, userId, startedAt: { gte: r.from, lt: r.to }, endedAt: { not: null } }, select: { startedAt: true, durationSec: true } }),
    ctx.prisma.sanction.count({ where: { guildId: g, targetId: userId, createdAt: { gte: r.from, lt: r.to } } }),
  ]);
  const byHour = Array<number>(24).fill(0);
  for (const h of hours) byHour[h.h] = Number(h.count);
  const byWeekday = Array<number>(7).fill(0);
  for (const d of wdays) byWeekday[d.d] = Number(d.count);
  const vByDay = new Map<string, number>();
  let totalSec = 0;
  for (const s of sessions) {
    totalSec += s.durationSec ?? 0;
    vByDay.set(dayKey(s.startedAt), (vByDay.get(dayKey(s.startedAt)) ?? 0) + (s.durationSec ?? 0));
  }
  return {
    messages: {
      total: days.reduce((n, d) => n + Number(d.count), 0),
      byDay: days.map((d) => ({ day: dayKey(d.day), count: Number(d.count) })),
      byHour, byWeekday,
      topChannels: channels.map((c) => ({ channelId: c.channelId, count: Number(c.count) })),
    },
    voice: { sessions: sessions.length, totalSec, byDay: [...vByDay].sort().map(([day, t]) => ({ day, totalSec: t })) },
    sanctions,
  };
}

/** Statistiques individuelles : agrégats SQL sur `MessageHourly` et `VoiceSession`, jamais de balayage des événements bruts. */
export async function getMemberAnalytics(ctx: ServiceContext, actor: Actor, userId: string, q: { from: Date; to: Date; compareTo?: DateRange | undefined }) {
  await requirePermission(ctx, actor, 'activity.read', { targetId: userId });
  check(q);
  if (q.compareTo) check(q.compareTo);
  const g = ctx.guildId;
  const [current, previous, joins, roleEvolution, sanctionRows, first] = await Promise.all([
    period(ctx, userId, q),
    q.compareTo ? period(ctx, userId, q.compareTo) : Promise.resolve(null),
    ctx.prisma.activityEvent.findMany({ where: { guildId: g, userId, type: { startsWith: 'member.' }, at: { gte: q.from, lt: q.to } }, orderBy: { at: 'asc' }, select: { at: true, type: true } }),
    ctx.prisma.roleChange.findMany({ where: { guildId: g, userId, at: { gte: q.from, lt: q.to } }, orderBy: { at: 'asc' } }),
    ctx.prisma.sanction.findMany({ where: { guildId: g, targetId: userId, createdAt: { gte: q.from, lt: q.to } }, select: { createdAt: true } }),
    ctx.prisma.messageEvent.findFirst({ where: { guildId: g, userId }, orderBy: { at: 'asc' }, select: { at: true } }),
  ]);
  const sByDay = new Map<string, number>();
  for (const s of sanctionRows) sByDay.set(dayKey(s.createdAt), (sByDay.get(dayKey(s.createdAt)) ?? 0) + 1);
  const delta = (a: number, b: number) => ({ current: a, previous: b, diff: a - b, pct: b === 0 ? null : Math.round(((a - b) / b) * 1000) / 10 });
  return {
    messages: current.messages,
    voice: current.voice,
    joins: joins.map((j) => ({ at: j.at, kind: j.type.replace('member.', '') })),
    roleEvolution,
    sanctionEvolution: [...sByDay].sort().map(([day, count]) => ({ day, count })),
    ...(previous
      ? { comparison: { messages: delta(current.messages.total, previous.messages.total), voiceSec: delta(current.voice.totalSec, previous.voice.totalSec), sanctions: delta(current.sanctions, previous.sanctions) } }
      : {}),
    observed: { messagesSince: first?.at ?? null },
  };
}
