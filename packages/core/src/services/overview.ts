import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { requirePermission } from './audit';

const DAY = 86_400_000;

/** Statistiques réelles pour la vue d'ensemble (aucune donnée simulée). */
export async function getOverview(ctx: ServiceContext, actor: Actor, days = 30) {
  await requirePermission(ctx, actor, 'member.view');
  const grants = await ctx.grantsFor(actor);
  const since = new Date(ctx.now().getTime() - days * DAY);
  const guild = await ctx.gateway.getGuild();
  const canSanctions = grants.has('sanction.view');

  const [snapshots, activeSanctions, recent] = await Promise.all([
    ctx.prisma.memberSnapshot.findMany({ where: { guildId: ctx.guildId, at: { gte: since } }, orderBy: { at: 'asc' } }),
    canSanctions ? ctx.prisma.sanction.count({ where: { guildId: ctx.guildId, status: 'ACTIVE' } }) : Promise.resolve(null),
    canSanctions
      ? ctx.prisma.sanction.findMany({ where: { guildId: ctx.guildId, createdAt: { gte: since } }, select: { type: true, createdAt: true } })
      : Promise.resolve(null),
  ]);

  const perDay = new Map<string, Record<string, number>>();
  for (const s of recent ?? []) {
    const key = s.createdAt.toISOString().slice(0, 10);
    const row = perDay.get(key) ?? {};
    row[s.type] = (row[s.type] ?? 0) + 1;
    perDay.set(key, row);
  }
  const byType: Record<string, number> = {};
  for (const s of recent ?? []) byType[s.type] = (byType[s.type] ?? 0) + 1;

  return {
    guild: { id: guild.id, name: guild.name, iconUrl: guild.iconUrl ?? null, memberCount: guild.memberCount },
    activeSanctions,
    members: snapshots.map((s) => ({ at: s.at, memberCount: s.memberCount, joins: s.joins, leaves: s.leaves })),
    sanctionsByDay: canSanctions ? [...perDay.entries()].sort().map(([day, counts]) => ({ day, counts })) : null,
    sanctionsByType: canSanctions ? byType : null,
  };
}
