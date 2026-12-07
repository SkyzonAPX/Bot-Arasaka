import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';
import { withMaintenance } from '../db/maintenance';
import { loadModuleConfig } from './config';

const DAY_MS = 86_400_000;
const ERASED = 'effacé';

/** Identifiant pseudonymisé : permet de relier des enregistrements entre eux sans révéler le compte. */
export function hashUserId(guildId: string, userId: string): string {
  return `erased:${createHash('sha256').update(`${guildId}:${userId}`).digest('hex').slice(0, 16)}`;
}

export interface PurgeResult {
  messages: number;
  logs: number;
}

/** Purge quotidienne : messages archivés, journaux et données techniques périmées. */
export async function purgeExpired(ctx: ServiceContext): Promise<PurgeResult> {
  const cfg = await loadModuleConfig(ctx, 'logging');
  const now = ctx.now().getTime();
  const messageCutoff = new Date(now - cfg.messageRetentionDays * DAY_MS);
  const logCutoff = new Date(now - cfg.retentionDays * DAY_MS);
  const [messages, logs] = await Promise.all([
    ctx.prisma.messageLog.deleteMany({ where: { guildId: ctx.guildId, createdAt: { lt: messageCutoff } } }),
    ctx.prisma.logEntry.deleteMany({ where: { guildId: ctx.guildId, createdAt: { lt: logCutoff } } }),
  ]);
  await Promise.all([
    ctx.prisma.securityEvent.deleteMany({ where: { guildId: ctx.guildId, createdAt: { lt: logCutoff } } }),
    ctx.prisma.automodHit.deleteMany({ where: { guildId: ctx.guildId, createdAt: { lt: logCutoff } } }),
    ctx.prisma.bulkToken.deleteMany({ where: { guildId: ctx.guildId, expiresAt: { lt: new Date(now - DAY_MS) } } }),
    ctx.prisma.scheduledJob.deleteMany({ where: { guildId: ctx.guildId, status: 'done', createdAt: { lt: new Date(now - 30 * DAY_MS) } } }),
    // Tickets fermés : messages et transcriptions suivent la durée de rétention des journaux.
    ctx.prisma.ticketTranscript.deleteMany({ where: { ticket: { guildId: ctx.guildId, status: 'closed', closedAt: { lt: logCutoff } } } }),
    ctx.prisma.ticketMessage.deleteMany({ where: { ticket: { guildId: ctx.guildId, status: 'closed', closedAt: { lt: logCutoff } } } }),
    ctx.prisma.poll.deleteMany({ where: { guildId: ctx.guildId, status: 'closed', closedAt: { lt: logCutoff } } }),
    ctx.prisma.session.deleteMany({ where: { expiresAt: { lt: new Date(now - DAY_MS) } } }),
  ]);
  return { messages: messages.count, logs: logs.count };
}

/**
 * Droit à l'effacement : retire noms, avatars, contenus de messages et notes d'un membre.
 * Les sanctions sont conservées (numéro de cas, motif) mais rattachées à un identifiant haché ;
 * la trace d'audit ne nomme pas la personne.
 */
export async function eraseMemberData(ctx: ServiceContext, actor: Actor, userId: string): Promise<{ erasedRef: string }> {
  await requirePermission(ctx, actor, 'access.manage');
  if (!/^\d{5,25}$/.test(userId)) throw new ValidationError('Identifiant Discord invalide.');
  const bot = await ctx.gateway.getBotMember();
  if (userId === bot.id || ctx.ownerIds.includes(userId)) throw new ValidationError('Ce compte ne peut pas être effacé.');
  const guild = await ctx.gateway.getGuild();
  if (userId === guild.ownerId) throw new ValidationError('Ce compte ne peut pas être effacé.');

  const g = ctx.guildId;
  const ref = hashUserId(g, userId);
  const active = await ctx.prisma.sanction.count({ where: { guildId: g, targetId: userId, status: 'ACTIVE', type: { notIn: ['WARN', 'KICK', 'UNBAN', 'SOFTBAN', 'PURGE'] } } });
  if (active > 0) throw new ValidationError('Ce membre a une sanction active : levez-la (ou attendez son expiration) avant l’effacement.');
  const known =
    (await ctx.prisma.memberProfile.count({ where: { guildId: g, userId } })) +
    (await ctx.prisma.sanction.count({ where: { guildId: g, targetId: userId } })) +
    (await ctx.prisma.messageLog.count({ where: { guildId: g, authorId: userId } }));
  if (known === 0) throw new NotFoundError('Aucune donnée enregistrée pour ce membre.');

  await withMaintenance(ctx.prisma, async (tx) => {
    await Promise.all([
    tx.memberProfile.upsert({
      where: { guildId_userId: { guildId: g, userId } },
      create: { guildId: g, userId, username: ERASED, roleIds: [], erasedAt: ctx.now() },
      update: { username: ERASED, displayName: null, avatar: null, banner: null, roleIds: [], erasedAt: ctx.now() },
    }),
    tx.messageLog.updateMany({ where: { guildId: g, authorId: userId }, data: { authorId: ref, content: `[${ERASED}]`, edits: [] } }),
    tx.staffNote.deleteMany({ where: { guildId: g, targetId: userId } }),
    tx.sanction.updateMany({ where: { guildId: g, targetId: userId }, data: { targetId: ref } }),
    tx.modCase.updateMany({ where: { guildId: g, targetId: userId }, data: { targetId: ref } }),
    tx.logEntry.updateMany({ where: { guildId: g, targetId: userId }, data: { targetId: ref, summary: `[${ERASED}]`, data: {} } }),
    tx.logEntry.updateMany({ where: { guildId: g, actorId: userId }, data: { actorId: ref, summary: `[${ERASED}]`, data: {} } }),
    tx.auditLog.updateMany({ where: { guildId: g, targetId: userId }, data: { targetId: ref, before: Prisma.DbNull, after: Prisma.DbNull, meta: Prisma.DbNull } }),
    tx.automodHit.updateMany({ where: { guildId: g, userId }, data: { userId: ref } }),
    tx.pollVote.deleteMany({ where: { userId, poll: { guildId: g } } }),
    tx.ticketParticipant.deleteMany({ where: { userId, ticket: { guildId: g } } }),
    tx.ticketMessage.updateMany({ where: { authorId: userId, ticket: { guildId: g } }, data: { authorId: ref, authorName: ERASED, content: `[${ERASED}]` } }),
    tx.ticket.updateMany({ where: { guildId: g, openerId: userId }, data: { openerId: ref, subject: null } }),
    ]);
  });
  // Les transcriptions figées contiennent le texte d'origine : on supprime celles des tickets où la personne apparaît.
  await ctx.prisma.ticketTranscript.deleteMany({
    where: { ticket: { guildId: g, OR: [{ openerId: ref }, { messages: { some: { authorId: ref } } }] } },
  });
  await withMaintenance(ctx.prisma, (tx) => tx.auditLog.updateMany({ where: { guildId: g, actorId: userId }, data: { actorId: ref } }));
  await ctx.prisma.user.updateMany({ where: { id: userId }, data: { username: ERASED, globalName: null, avatar: null } });

  // Trace d'audit non nominative : seule la référence hachée est conservée.
  await audit(ctx, { actor, action: 'privacy.erase', targetId: ref, meta: { ref } });
  return { erasedRef: ref };
}
