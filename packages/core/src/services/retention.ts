import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';
import { withMaintenance } from '../db/maintenance';
import { loadModuleConfig } from './config';

const DAY_MS = 86_400_000;
const ERASED = 'effacé';

/**
 * Référence d'effacement : jeton aléatoire propre à cet effacement. Un hachage des identifiants Discord (publics)
 * permettrait de retrouver la personne en le recalculant ; ici, rien ne relie la référence au compte.
 */
export function newErasureRef(): string {
  return `erased:${randomBytes(8).toString('hex')}`;
}

export interface PurgeResult {
  messages: number;
  logs: number;
  activity: number;
  aggregates: number;
  audit: number;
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
  // Tables append-only : la purge passe par la session de maintenance.
  const activityCutoff = new Date(now - cfg.activityRetentionDays * DAY_MS);
  const aggregateCutoff = new Date(now - cfg.aggregateRetentionDays * DAY_MS);
  const auditCutoff = new Date(now - cfg.auditRetentionDays * DAY_MS);
  const g = ctx.guildId;
  const counts = await withMaintenance(ctx.prisma, async (tx) => {
    const act =
      (await tx.messageEvent.deleteMany({ where: { guildId: g, at: { lt: activityCutoff } } })).count +
      (await tx.voiceEvent.deleteMany({ where: { guildId: g, at: { lt: activityCutoff } } })).count +
      (await tx.voiceSession.deleteMany({ where: { guildId: g, endedAt: { lt: activityCutoff } } })).count +
      (await tx.activityEvent.deleteMany({ where: { guildId: g, at: { lt: activityCutoff } } })).count +
      (await tx.roleChange.deleteMany({ where: { guildId: g, at: { lt: activityCutoff } } })).count +
      (await tx.nicknameChange.deleteMany({ where: { guildId: g, at: { lt: activityCutoff } } })).count;
    const agg = (await tx.messageHourly.deleteMany({ where: { guildId: g, hour: { lt: aggregateCutoff } } })).count;
    const aud =
      (await tx.auditLog.deleteMany({ where: { guildId: g, createdAt: { lt: auditCutoff } } })).count +
      (await tx.automationEvent.deleteMany({ where: { guildId: g, at: { lt: auditCutoff } } })).count;
    return { act, agg, aud };
  });
  return { messages: messages.count, logs: logs.count, activity: counts.act, aggregates: counts.agg, audit: counts.aud };
}

/** Export JSONL des entrées d'audit qui seraient purgées : à conserver avant la purge si besoin d'archives. */
export async function exportExpiredAudit(ctx: ServiceContext, actor: Actor): Promise<{ filename: string; contentType: string; body: string; count: number }> {
  await requirePermission(ctx, actor, 'audit.export');
  const cfg = await loadModuleConfig(ctx, 'logging');
  const showTech = (await ctx.grantsFor(actor)).has('audit.settings');
  const cutoff = new Date(ctx.now().getTime() - cfg.auditRetentionDays * DAY_MS);
  const rows = await ctx.prisma.auditLog.findMany({ where: { guildId: ctx.guildId, createdAt: { lt: cutoff } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 50_000 });
  await audit(ctx, { actor, action: 'audit.export', meta: { kind: 'expired', rows: rows.length, cutoff: cutoff.toISOString() } });
  return {
    filename: `audit-expire-${ctx.now().toISOString().slice(0, 10)}.jsonl`,
    contentType: 'application/x-ndjson',
    body: rows.map((r) => JSON.stringify(showTech ? r : { ...r, ip: null, userAgent: null })).join('\n') + (rows.length ? '\n' : ''),
    count: rows.length,
  };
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
  const ref = newErasureRef();
  const active = await ctx.prisma.sanction.count({ where: { guildId: g, targetId: userId, status: 'ACTIVE', type: { notIn: ['WARN', 'KICK', 'UNBAN', 'SOFTBAN', 'PURGE'] } } });
  if (active > 0) throw new ValidationError('Ce membre a une sanction active : levez-la (ou attendez son expiration) avant l’effacement.');
  const known =
    (await ctx.prisma.memberProfile.count({ where: { guildId: g, userId } })) +
    (await ctx.prisma.sanction.count({ where: { guildId: g, targetId: userId } })) +
    (await ctx.prisma.messageLog.count({ where: { guildId: g, authorId: userId } }));
  if (known === 0) throw new NotFoundError('Aucune donnée enregistrée pour ce membre.');

  await withMaintenance(ctx.prisma, async (tx) => {
    await Promise.all([
      tx.messageEvent.updateMany({ where: { guildId: g, userId }, data: { userId: ref } }),
      tx.voiceEvent.updateMany({ where: { guildId: g, userId }, data: { userId: ref } }),
      tx.voiceSession.updateMany({ where: { guildId: g, userId }, data: { userId: ref } }),
      tx.activityEvent.updateMany({ where: { guildId: g, userId }, data: { userId: ref, data: Prisma.DbNull } }),
      tx.roleChange.updateMany({ where: { guildId: g, userId }, data: { userId: ref } }),
      tx.nicknameChange.updateMany({ where: { guildId: g, userId }, data: { userId: ref, oldNick: null, newNick: null } }),
      tx.automationEvent.updateMany({ where: { guildId: g, userId }, data: { userId: ref, detail: Prisma.DbNull } }),
      tx.memberTag.deleteMany({ where: { guildId: g, userId } }),
      tx.messageHourly.deleteMany({ where: { guildId: g, userId } }),
    tx.memberProfile.upsert({
      where: { guildId_userId: { guildId: g, userId } },
      create: { guildId: g, userId, username: ERASED, roleIds: [], erasedAt: ctx.now() },
      update: { username: ERASED, displayName: null, avatar: null, banner: null, roleIds: [], category: null, trustLevel: 0, watchStatus: 'none', messageCount: 0, lastActivityAt: null, erasedAt: ctx.now() },
    }),
    tx.messageLog.updateMany({ where: { guildId: g, authorId: userId }, data: { authorId: ref, content: `[${ERASED}]`, edits: [] } }),
    tx.staffNote.deleteMany({ where: { guildId: g, targetId: userId } }),
    tx.sanction.updateMany({ where: { guildId: g, targetId: userId }, data: { targetId: ref } }),
    tx.modCase.updateMany({ where: { guildId: g, targetId: userId }, data: { targetId: ref } }),
    tx.logEntry.updateMany({ where: { guildId: g, targetId: userId }, data: { targetId: ref, summary: `[${ERASED}]`, data: {} } }),
    tx.logEntry.updateMany({ where: { guildId: g, actorId: userId }, data: { actorId: ref, summary: `[${ERASED}]`, data: {} } }),
    tx.auditLog.updateMany({ where: { guildId: g, targetId: userId }, data: { targetId: ref, before: Prisma.DbNull, after: Prisma.DbNull, meta: Prisma.DbNull, oldValue: Prisma.DbNull, newValue: Prisma.DbNull, reason: null } }),
    tx.automodHit.updateMany({ where: { guildId: g, userId }, data: { userId: ref } }),
    // Identifiants cités dans des entrées d'autres personnes (filtres d'export, assignations, notes supprimées…) ou des alertes.
    tx.$executeRaw`UPDATE "AuditLog" SET "meta" = NULL, "before" = NULL, "after" = NULL, "oldValue" = NULL, "newValue" = NULL, "reason" = NULL
      WHERE "guildId" = ${g} AND ("meta"::text LIKE ${'%' + userId + '%'} OR "before"::text LIKE ${'%' + userId + '%'} OR "after"::text LIKE ${'%' + userId + '%'}
        OR "oldValue"::text LIKE ${'%' + userId + '%'} OR "newValue"::text LIKE ${'%' + userId + '%'})`,
    tx.$executeRaw`UPDATE "SecurityEvent" SET "summary" = ${`[${ERASED}]`}, "data" = '{}'::jsonb
      WHERE "guildId" = ${g} AND ("data"::text LIKE ${'%' + userId + '%'} OR "summary" LIKE ${'%' + userId + '%'})`,
    tx.modCase.updateMany({ where: { guildId: g, assigneeId: userId }, data: { assigneeId: ref } }),
    tx.memberTag.updateMany({ where: { guildId: g, createdBy: userId }, data: { createdBy: ref } }),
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
