import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';

export async function openCase(ctx: ServiceContext, actor: Actor, input: { targetId: string; title?: string }) {
  await requirePermission(ctx, actor, 'member.warn', { targetId: input.targetId });
  const created = await ctx.prisma.modCase.create({
    data: { guildId: ctx.guildId, targetId: input.targetId, title: input.title ?? null, openedBy: actor.discordUserId, createdAt: ctx.now() },
  });
  await audit(ctx, { actor, action: 'case.open', targetId: input.targetId, after: { id: created.id } });
  return created;
}

export async function attachToCase(ctx: ServiceContext, actor: Actor, sanctionId: string, caseId: string): Promise<void> {
  await requirePermission(ctx, actor, 'member.warn');
  const [sanction, modCase] = await Promise.all([
    ctx.prisma.sanction.findFirst({ where: { id: sanctionId, guildId: ctx.guildId } }),
    ctx.prisma.modCase.findFirst({ where: { id: caseId, guildId: ctx.guildId } }),
  ]);
  if (!sanction || !modCase) throw new NotFoundError('Sanction ou dossier introuvable.');
  if (sanction.targetId !== modCase.targetId) {
    throw new ValidationError('Un dossier ne regroupe que les sanctions d’un même membre.');
  }
  await ctx.prisma.sanction.update({ where: { id: sanctionId }, data: { caseId } });
  await audit(ctx, { actor, action: 'case.attach', targetId: sanction.targetId, meta: { sanctionId, caseId } });
}

export async function closeCase(ctx: ServiceContext, actor: Actor, caseId: string): Promise<void> {
  await requirePermission(ctx, actor, 'member.warn');
  const res = await ctx.prisma.modCase.updateMany({
    where: { id: caseId, guildId: ctx.guildId, status: 'open' },
    data: { status: 'closed', closedAt: ctx.now() },
  });
  if (res.count === 0) throw new NotFoundError('Dossier introuvable ou déjà fermé.');
  await audit(ctx, { actor, action: 'case.close', meta: { caseId } });
}

export interface CaseFilter {
  targetId?: string | undefined;
  status?: 'open' | 'closed' | undefined;
  /** Identifiant d'un modérateur, ou `none` pour les dossiers sans responsable. */
  assigneeId?: string | undefined;
}

export async function listCases(ctx: ServiceContext, actor: Actor, filter: CaseFilter = {}) {
  await requirePermission(ctx, actor, 'sanction.view');
  const rows = await ctx.prisma.modCase.findMany({
    where: {
      guildId: ctx.guildId,
      ...(filter.targetId ? { targetId: filter.targetId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.assigneeId ? { assigneeId: filter.assigneeId === 'none' ? null : filter.assigneeId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { sanctions: true } } },
    take: 200,
  });
  return rows.map(({ _count, ...c }) => ({ ...c, sanctionCount: _count.sanctions }));
}
