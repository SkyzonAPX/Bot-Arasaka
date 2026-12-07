import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { requirePermission } from './audit';

const DAY = 86_400_000;
const lim = (n: number | undefined, def = 50) => Math.min(Math.max(n ?? def, 1), 100);


/**
 * Pagination par date décroissante sans perte : les lignes partageant l'horodatage de la dernière ligne
 * (ex. plusieurs rôles changés d'un coup) sont toujours rendues ensemble, puis `nextBefore` les exclut.
 */
async function pageByTime<T extends { id: string }>(
  take: number,
  fetchPage: (take: number) => Promise<T[]>,
  fetchTies: (at: Date) => Promise<T[]>,
  at: (row: T) => Date,
): Promise<{ items: T[]; nextBefore: Date | null }> {
  const rows = await fetchPage(take + 1);
  if (rows.length <= take) return { items: rows, nextBefore: null };
  const items = rows.slice(0, take);
  const last = at(items[items.length - 1]!);
  const seen = new Set(items.map((r) => r.id));
  for (const tie of await fetchTies(last)) if (!seen.has(tie.id)) items.push(tie);
  return { items, nextBefore: last };
}

/** Vue d'ensemble de l'activité d'un membre : compteurs dénormalisés et fenêtres récentes (jamais de contenu). */
export async function getMemberActivity(ctx: ServiceContext, actor: Actor, userId: string) {
  await requirePermission(ctx, actor, 'activity.read', { targetId: userId });
  const g = ctx.guildId;
  const now = ctx.now();
  const [profile, first, last7, last30, voice, open] = await Promise.all([
    ctx.prisma.memberProfile.findUnique({ where: { guildId_userId: { guildId: g, userId } }, select: { messageCount: true, lastActivityAt: true } }),
    ctx.prisma.messageEvent.findFirst({ where: { guildId: g, userId }, orderBy: { at: 'asc' }, select: { at: true } }),
    ctx.prisma.messageHourly.aggregate({ where: { guildId: g, userId, hour: { gte: new Date(now.getTime() - 7 * DAY) } }, _sum: { count: true } }),
    ctx.prisma.messageHourly.aggregate({ where: { guildId: g, userId, hour: { gte: new Date(now.getTime() - 30 * DAY) } }, _sum: { count: true } }),
    ctx.prisma.voiceSession.aggregate({ where: { guildId: g, userId, endedAt: { not: null } }, _sum: { durationSec: true }, _count: { _all: true } }),
    ctx.prisma.voiceSession.findFirst({ where: { guildId: g, userId, endedAt: null } }),
  ]);
  return {
    messageCount: profile?.messageCount ?? 0,
    lastActivityAt: profile?.lastActivityAt ?? null,
    messagesLast7Days: last7._sum.count ?? 0,
    messagesLast30Days: last30._sum.count ?? 0,
    voiceSessions: voice._count._all,
    voiceTotalSec: voice._sum.durationSec ?? 0,
    inVoiceNow: open !== null,
    /** Les données ne remontent pas avant la première observation : rien n'est reconstitué rétroactivement. */
    observedSince: first?.at ?? null,
  };
}

export async function listVoiceSessions(ctx: ServiceContext, actor: Actor, userId: string, q: { before?: Date | undefined; limit?: number | undefined } = {}) {
  await requirePermission(ctx, actor, 'activity.read', { targetId: userId });
  const take = lim(q.limit);
  const base = { guildId: ctx.guildId, userId };
  return pageByTime(
    take,
    (n) => ctx.prisma.voiceSession.findMany({ where: { ...base, ...(q.before ? { startedAt: { lt: q.before } } : {}) }, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], take: n }),
    (t) => ctx.prisma.voiceSession.findMany({ where: { ...base, startedAt: t } }),
    (r) => r.startedAt,
  );
}

export async function listRoleChanges(ctx: ServiceContext, actor: Actor, userId: string, q: { before?: Date | undefined; limit?: number | undefined } = {}) {
  await requirePermission(ctx, actor, 'activity.read', { targetId: userId });
  const take = lim(q.limit);
  const base = { guildId: ctx.guildId, userId };
  return pageByTime(
    take,
    (n) => ctx.prisma.roleChange.findMany({ where: { ...base, ...(q.before ? { at: { lt: q.before } } : {}) }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: n }),
    (t) => ctx.prisma.roleChange.findMany({ where: { ...base, at: t } }),
    (r) => r.at,
  );
}

export async function listNicknameChanges(ctx: ServiceContext, actor: Actor, userId: string, q: { before?: Date | undefined; limit?: number | undefined } = {}) {
  await requirePermission(ctx, actor, 'activity.read', { targetId: userId });
  const take = lim(q.limit);
  const base = { guildId: ctx.guildId, userId };
  return pageByTime(
    take,
    (n) => ctx.prisma.nicknameChange.findMany({ where: { ...base, ...(q.before ? { at: { lt: q.before } } : {}) }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: n }),
    (t) => ctx.prisma.nicknameChange.findMany({ where: { ...base, at: t } }),
    (r) => r.at,
  );
}

export async function listAutomationEvents(ctx: ServiceContext, actor: Actor, q: { userId?: string | undefined; ruleId?: string | undefined; before?: Date | undefined; limit?: number | undefined } = {}) {
  await requirePermission(ctx, actor, 'audit.read');
  const take = lim(q.limit);
  const base = { guildId: ctx.guildId, ...(q.userId ? { userId: q.userId } : {}), ...(q.ruleId ? { ruleId: q.ruleId } : {}) };
  return pageByTime(
    take,
    (n) => ctx.prisma.automationEvent.findMany({ where: { ...base, ...(q.before ? { at: { lt: q.before } } : {}) }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: n }),
    (t) => ctx.prisma.automationEvent.findMany({ where: { ...base, at: t } }),
    (r) => r.at,
  );
}
