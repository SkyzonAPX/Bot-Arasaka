import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';

const MIN_MS = 60_000;
const MAX_MS = 30 * 86_400_000;
/** Plafond par opération : la suppression se fait message par message (limites de débit de Discord). */
export const PURGE_MEMBER_MAX = 200;

/** Supprime sur Discord un message conservé d'un membre (le salon est retrouvé dans le journal des messages). */
export async function deleteMemberMessage(ctx: ServiceContext, actor: Actor, userId: string, messageId: string): Promise<{ alreadyGone: boolean }> {
  await requirePermission(ctx, actor, 'message.purge', { targetId: userId });
  const row = await ctx.prisma.messageLog.findUnique({ where: { guildId_messageId: { guildId: ctx.guildId, messageId } } });
  if (!row || row.authorId !== userId) throw new NotFoundError('Message introuvable dans l’historique de ce membre.');
  const removed = await ctx.gateway.deleteMessage(row.channelId, row.messageId, `Supprimé depuis le tableau de bord par ${actor.discordUserId}`);
  if (!row.deletedAt) await ctx.prisma.messageLog.update({ where: { id: row.id }, data: { deletedAt: ctx.now() } });
  await audit(ctx, { actor, action: 'member.message.delete', targetId: userId, meta: { channelId: row.channelId, messageId, alreadyGone: !removed } });
  return { alreadyGone: !removed };
}

export interface MemberPurgeResult { matched: number; deleted: number; failed: number; capped: boolean }

/**
 * Supprime les messages conservés d'un membre sur la période (« les dernières N minutes/heures/jours »).
 * `dryRun` ne supprime rien et renvoie seulement le nombre de messages concernés.
 * Seuls les messages présents dans le journal (journalisation du contenu activée) sont connus et supprimables.
 */
export async function purgeMemberMessages(ctx: ServiceContext, actor: Actor, userId: string, input: { durationMs: number; dryRun?: boolean | undefined }): Promise<MemberPurgeResult> {
  await requirePermission(ctx, actor, 'message.purge', { targetId: userId });
  if (!Number.isFinite(input.durationMs) || input.durationMs < MIN_MS || input.durationMs > MAX_MS) {
    throw new ValidationError('La période doit être comprise entre 1 minute et 30 jours.');
  }
  const since = new Date(ctx.now().getTime() - input.durationMs);
  const where = { guildId: ctx.guildId, authorId: userId, deletedAt: null, createdAt: { gte: since } };
  const total = await ctx.prisma.messageLog.count({ where });
  if (input.dryRun) return { matched: total, deleted: 0, failed: 0, capped: total > PURGE_MEMBER_MAX };
  const rows = await ctx.prisma.messageLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: PURGE_MEMBER_MAX });
  let deleted = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await ctx.gateway.deleteMessage(row.channelId, row.messageId, `Purge des messages de ${userId} par ${actor.discordUserId}`);
      await ctx.prisma.messageLog.updateMany({ where: { id: row.id, deletedAt: null }, data: { deletedAt: ctx.now() } });
      deleted++;
    } catch (error) {
      failed++;
      ctx.logger.warn({ err: error, messageId: row.messageId }, 'suppression d’un message du membre impossible');
    }
  }
  await audit(ctx, { actor, action: 'member.messages.purge', targetId: userId, meta: { durationMs: input.durationMs, matched: total, deleted, failed } });
  return { matched: total, deleted, failed, capped: total > PURGE_MEMBER_MAX };
}
