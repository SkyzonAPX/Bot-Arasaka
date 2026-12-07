import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { requirePermission } from './audit';

const DAY = 86_400_000;
const lim = (n: number | undefined, def = 50) => Math.min(Math.max(n ?? def, 1), 100);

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
  const rows = await ctx.prisma.voiceSession.findMany({
    where: { guildId: ctx.guildId, userId, ...(q.before ? { startedAt: { lt: q.before } } : {}) },
    orderBy: { startedAt: 'desc' }, take: take + 1,
  });
  const items = rows.slice(0, take);
  return { items, nextBefore: rows.length > take ? (items.at(-1)?.startedAt ?? null) : null };
}

export async function listRoleChanges(ctx: ServiceContext, actor: Actor, userId: string, q: { before?: Date | undefined; limit?: number | undefined } = {}) {
  await requirePermission(ctx, actor, 'activity.read', { targetId: userId });
  const take = lim(q.limit);
  const rows = await ctx.prisma.roleChange.findMany({ where: { guildId: ctx.guildId, userId, ...(q.before ? { at: { lt: q.before } } : {}) }, orderBy: { at: 'desc' }, take: take + 1 });
  const items = rows.slice(0, take);
  return { items, nextBefore: rows.length > take ? (items.at(-1)?.at ?? null) : null };
}

export async function listNicknameChanges(ctx: ServiceContext, actor: Actor, userId: string, q: { before?: Date | undefined; limit?: number | undefined } = {}) {
  await requirePermission(ctx, actor, 'activity.read', { targetId: userId });
  const take = lim(q.limit);
  const rows = await ctx.prisma.nicknameChange.findMany({ where: { guildId: ctx.guildId, userId, ...(q.before ? { at: { lt: q.before } } : {}) }, orderBy: { at: 'desc' }, take: take + 1 });
  const items = rows.slice(0, take);
  return { items, nextBefore: rows.length > take ? (items.at(-1)?.at ?? null) : null };
}

export async function listAutomationEvents(ctx: ServiceContext, actor: Actor, q: { userId?: string | undefined; ruleId?: string | undefined; before?: Date | undefined; limit?: number | undefined } = {}) {
  await requirePermission(ctx, actor, 'audit.read');
  const take = lim(q.limit);
  const rows = await ctx.prisma.automationEvent.findMany({
    where: { guildId: ctx.guildId, ...(q.userId ? { userId: q.userId } : {}), ...(q.ruleId ? { ruleId: q.ruleId } : {}), ...(q.before ? { at: { lt: q.before } } : {}) },
    orderBy: { at: 'desc' }, take: take + 1,
  });
  const items = rows.slice(0, take);
  return { items, nextBefore: rows.length > take ? (items.at(-1)?.at ?? null) : null };
}
