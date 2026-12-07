import type { Sanction, SanctionType } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { DiscordFailureError, ForbiddenError, HierarchyError, NotFoundError, ValidationError } from '../errors';
import { assertBotCanActOn, assertCanActOn } from '../guards/targetGuard';
import { dangerousPermissions, type PermissionKey } from '../permissions';
import type { MessagePayload } from '../ports/discordGateway';
import { audit, requirePermission } from './audit';
import { loadModerationConfig } from './moderationConfig';
import { closeActiveSanctions, findTriggeredThreshold, recordSanction } from './sanctions';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TIMEOUT_MS = 28 * DAY_MS;
const MAX_TEMP_BAN_MS = 365 * DAY_MS;
const MAX_REASON = 512;
const MAX_DM = 2000;

export interface ActionResult {
  sanction?: Sanction;
  /** Sanction automatique déclenchée par un seuil d'avertissements. */
  autoSanction?: Sanction;
  dmDelivered?: boolean;
  deleted?: number;
}

const AUTOMOD_ACTOR: Actor = { source: 'automod', discordUserId: 'automod' };
const isHuman = (actor: Actor) => actor.source === 'dashboard' || actor.source === 'discord';

// ---------- limitation des messages privés (par modérateur) ----------

const dmLog = new Map<string, number[]>();

/** Réinitialise la limite de DM (tests). */
export function resetDmLimiter(): void {
  dmLog.clear();
}

async function consumeDmBudget(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  const { dmPerHourPerModerator } = await loadModerationConfig(ctx);
  const key = `${ctx.guildId}:${actor.discordUserId}`;
  const nowMs = ctx.now().getTime();
  const recent = (dmLog.get(key) ?? []).filter((t) => nowMs - t < 60 * 60 * 1000);
  if (recent.length >= dmPerHourPerModerator) {
    dmLog.set(key, recent);
    return false;
  }
  recent.push(nowMs);
  dmLog.set(key, recent);
  return true;
}

async function notify(ctx: ServiceContext, actor: Actor, targetId: string, title: string, reason: string | undefined, extra?: string): Promise<boolean> {
  if (!(await consumeDmBudget(ctx, actor))) return false;
  const guild = await ctx.gateway.getGuild();
  const payload: MessagePayload = {
    embeds: [
      {
        title,
        description: `Message de l'équipe de modération de **${guild.name}**.`,
        color: 0xc8102e,
        fields: [
          ...(reason ? [{ name: 'Motif', value: reason }] : []),
          ...(extra ? [{ name: 'Détail', value: extra }] : []),
        ],
        timestamp: ctx.now().toISOString(),
      },
    ],
  };
  try {
    return await ctx.gateway.sendDm(targetId, payload);
  } catch (error) {
    ctx.logger.warn({ err: error, targetId }, 'DM de sanction non envoyé');
    return false;
  }
}

// ---------- validations ----------

function cleanReason(reason: string | undefined, required: boolean): string | undefined {
  const trimmed = reason?.trim();
  if (required && !trimmed) throw new ValidationError('Un motif est obligatoire pour cette action.');
  if (trimmed && trimmed.length > MAX_REASON) throw new ValidationError(`Le motif ne doit pas dépasser ${MAX_REASON} caractères.`);
  return trimmed || undefined;
}

function validateDuration(ms: number, max: number, label: string): void {
  if (!Number.isFinite(ms) || ms <= 0) throw new ValidationError('La durée doit être strictement positive.');
  if (ms > max) throw new ValidationError(`${label} : durée maximale dépassée (${Math.floor(max / DAY_MS)} jours).`);
}

export async function guardMember(ctx: ServiceContext, actor: Actor, permission: PermissionKey, targetId: string): Promise<void> {
  await requirePermission(ctx, actor, permission, { targetId });
  if (isHuman(actor)) await assertCanActOn(ctx.gateway, actor.discordUserId, targetId);
  else await assertBotCanActOn(ctx.gateway, targetId);
}

async function record(
  ctx: ServiceContext,
  actor: Actor,
  type: SanctionType,
  targetId: string,
  extra: { reason?: string | undefined; durationMs?: number | undefined; meta?: Record<string, unknown> | undefined } = {},
): Promise<Sanction> {
  return recordSanction(ctx, { targetId, type, moderatorId: actor.discordUserId, source: actor.source, ...extra });
}

// ---------- actions sur les membres ----------

export async function warn(ctx: ServiceContext, actor: Actor, input: { targetId: string; reason: string }): Promise<ActionResult> {
  const reason = cleanReason(input.reason, true);
  await guardMember(ctx, actor, 'member.warn', input.targetId);
  const sanction = await record(ctx, actor, 'WARN', input.targetId, { reason });
  const dmDelivered = await notify(ctx, actor, input.targetId, 'Avertissement', reason);
  await audit(ctx, { actor, action: 'moderation.warn', targetId: input.targetId, after: { case: sanction.caseNumber, reason } });

  const result: ActionResult = { sanction, dmDelivered };
  const threshold = await findTriggeredThreshold(ctx, input.targetId);
  if (threshold) {
    const why = `Seuil de ${threshold.count} avertissements atteint`;
    const config = await loadModerationConfig(ctx);
    try {
      if (threshold.action === 'TIMEOUT') {
        result.autoSanction = (await timeout(ctx, AUTOMOD_ACTOR, { targetId: input.targetId, durationMs: threshold.durationMs ?? config.defaultTimeoutMs, reason: why })).sanction;
      } else if (threshold.action === 'KICK') {
        result.autoSanction = (await kick(ctx, AUTOMOD_ACTOR, { targetId: input.targetId, reason: why })).sanction;
      } else {
        result.autoSanction = (await ban(ctx, AUTOMOD_ACTOR, { targetId: input.targetId, reason: why, durationMs: threshold.durationMs })).sanction;
      }
    } catch (error) {
      // L'avertissement reste valide ; l'échec de la sanction automatique est tracé, pas bloquant.
      ctx.logger.warn({ err: error, targetId: input.targetId }, 'sanction automatique de seuil non appliquée');
      await audit(ctx, { actor: AUTOMOD_ACTOR, action: 'moderation.threshold', outcome: 'failed', targetId: input.targetId, meta: { threshold } });
    }
  }
  return result;
}

export async function timeout(
  ctx: ServiceContext,
  actor: Actor,
  input: { targetId: string; durationMs: number; reason?: string },
): Promise<ActionResult> {
  validateDuration(input.durationMs, MAX_TIMEOUT_MS, 'Timeout');
  const reason = cleanReason(input.reason, false);
  await guardMember(ctx, actor, 'member.timeout', input.targetId);
  const until = new Date(ctx.now().getTime() + input.durationMs);
  await ctx.gateway.timeoutMember(input.targetId, until, reason);
  const sanction = await record(ctx, actor, 'TIMEOUT', input.targetId, { reason, durationMs: input.durationMs });
  const dmDelivered = await notify(ctx, actor, input.targetId, 'Exclusion temporaire', reason, `Jusqu'au ${until.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}`);
  await audit(ctx, { actor, action: 'moderation.timeout', targetId: input.targetId, after: { case: sanction.caseNumber, until: until.toISOString(), reason } });
  return { sanction, dmDelivered };
}

export async function untimeout(ctx: ServiceContext, actor: Actor, input: { targetId: string; reason?: string }): Promise<ActionResult> {
  const reason = cleanReason(input.reason, false);
  await guardMember(ctx, actor, 'member.timeout', input.targetId);
  await ctx.gateway.timeoutMember(input.targetId, null, reason);
  await closeActiveSanctions(ctx, input.targetId, 'TIMEOUT', actor.discordUserId);
  await audit(ctx, { actor, action: 'moderation.untimeout', targetId: input.targetId, meta: { reason } });
  return {};
}

export async function kick(ctx: ServiceContext, actor: Actor, input: { targetId: string; reason: string }): Promise<ActionResult> {
  const reason = cleanReason(input.reason, true);
  await guardMember(ctx, actor, 'member.kick', input.targetId);
  const dmDelivered = await notify(ctx, actor, input.targetId, 'Expulsion', reason);
  await ctx.gateway.kickMember(input.targetId, reason);
  const sanction = await record(ctx, actor, 'KICK', input.targetId, { reason });
  await audit(ctx, { actor, action: 'moderation.kick', targetId: input.targetId, after: { case: sanction.caseNumber, reason } });
  return { sanction, dmDelivered };
}

/** Un bannissement par identifiant reste possible pour un utilisateur absent du serveur (sauf propriétaire / bot). */
async function guardBan(ctx: ServiceContext, actor: Actor, targetId: string, permission: PermissionKey): Promise<boolean> {
  await requirePermission(ctx, actor, permission, { targetId });
  try {
    if (isHuman(actor)) await assertCanActOn(ctx.gateway, actor.discordUserId, targetId);
    else await assertBotCanActOn(ctx.gateway, targetId);
    return true;
  } catch (error) {
    if (!(error instanceof NotFoundError) || (await ctx.gateway.getMember(targetId))) throw error;
    const [guild, bot] = await Promise.all([ctx.gateway.getGuild(), ctx.gateway.getBotMember()]);
    if (targetId === guild.ownerId || targetId === bot.id || targetId === actor.discordUserId) {
      throw new HierarchyError('Cette cible est protégée.');
    }
    return false;
  }
}

export async function ban(
  ctx: ServiceContext,
  actor: Actor,
  input: { targetId: string; reason: string; durationMs?: number | undefined; deleteMessageSeconds?: number },
): Promise<ActionResult> {
  const reason = cleanReason(input.reason, true);
  if (input.durationMs !== undefined) validateDuration(input.durationMs, MAX_TEMP_BAN_MS, 'Ban temporaire');
  const del = input.deleteMessageSeconds ?? 0;
  if (!Number.isInteger(del) || del < 0 || del > 7 * 24 * 3600) throw new ValidationError('Suppression des messages : 0 à 7 jours.');
  const present = await guardBan(ctx, actor, input.targetId, 'member.ban');
  const dmDelivered = present ? await notify(ctx, actor, input.targetId, 'Bannissement', reason, input.durationMs ? 'Temporaire' : undefined) : false;
  await ctx.gateway.banMember(input.targetId, { reason, deleteMessageSeconds: del });
  const sanction = await record(ctx, actor, 'BAN', input.targetId, { reason, durationMs: input.durationMs });
  await audit(ctx, { actor, action: 'moderation.ban', targetId: input.targetId, after: { case: sanction.caseNumber, reason, durationMs: input.durationMs } });
  return { sanction, dmDelivered };
}

export async function unban(ctx: ServiceContext, actor: Actor, input: { targetId: string; reason?: string }): Promise<ActionResult> {
  const reason = cleanReason(input.reason, false);
  await requirePermission(ctx, actor, 'member.unban', { targetId: input.targetId });
  if (!(await ctx.gateway.isBanned(input.targetId))) throw new ValidationError('Cet utilisateur n’est pas banni.');
  await ctx.gateway.unbanMember(input.targetId, reason);
  await closeActiveSanctions(ctx, input.targetId, 'BAN', actor.discordUserId);
  const sanction = await record(ctx, actor, 'UNBAN', input.targetId, { reason });
  await audit(ctx, { actor, action: 'moderation.unban', targetId: input.targetId, after: { case: sanction.caseNumber, reason } });
  return { sanction };
}

export async function softban(
  ctx: ServiceContext,
  actor: Actor,
  input: { targetId: string; reason: string; deleteMessageSeconds?: number },
): Promise<ActionResult> {
  const reason = cleanReason(input.reason, true);
  const del = input.deleteMessageSeconds ?? 24 * 3600;
  if (!Number.isInteger(del) || del < 0 || del > 7 * 24 * 3600) throw new ValidationError('Suppression des messages : 0 à 7 jours.');
  await guardMember(ctx, actor, 'member.ban', input.targetId);
  const dmDelivered = await notify(ctx, actor, input.targetId, 'Expulsion (softban)', reason);
  await ctx.gateway.banMember(input.targetId, { reason, deleteMessageSeconds: del });
  try {
    await ctx.gateway.unbanMember(input.targetId, 'Softban : déban automatique');
  } catch (error) {
    // Le ban est appliqué mais n'a pas pu être levé : on le consigne comme un ban actif pour ne rien perdre.
    await record(ctx, actor, 'BAN', input.targetId, { reason: `${reason ?? ''} (softban : déban impossible)`.trim() });
    throw new DiscordFailureError('Le membre a été banni mais le déban automatique a échoué : débannissez-le manuellement.', error);
  }
  const sanction = await record(ctx, actor, 'SOFTBAN', input.targetId, { reason });
  await audit(ctx, { actor, action: 'moderation.softban', targetId: input.targetId, after: { case: sanction.caseNumber, reason } });
  return { sanction, dmDelivered };
}

export async function setNickname(
  ctx: ServiceContext,
  actor: Actor,
  input: { targetId: string; nickname: string | null; reason?: string },
): Promise<ActionResult> {
  const nickname = input.nickname?.trim() || null;
  if (nickname && nickname.length > 32) throw new ValidationError('Un pseudonyme ne peut pas dépasser 32 caractères.');
  const reason = cleanReason(input.reason, false);
  await guardMember(ctx, actor, 'member.nickname', input.targetId);
  const before = (await ctx.gateway.getMember(input.targetId))?.nickname ?? null;
  await ctx.gateway.setNickname(input.targetId, nickname, reason);
  const sanction = await record(ctx, actor, 'NICKNAME', input.targetId, { reason, meta: { before, after: nickname } });
  await audit(ctx, { actor, action: 'moderation.nickname', targetId: input.targetId, before: { nickname: before }, after: { nickname } });
  return { sanction };
}

export async function guardRole(ctx: ServiceContext, actor: Actor, roleId: string): Promise<void> {
  const roles = await ctx.gateway.listRoles();
  const role = roles.find((r) => r.id === roleId);
  if (!role) throw new NotFoundError('Rôle introuvable.');
  if (role.managed) throw new ValidationError('Ce rôle est géré par une intégration et ne peut pas être attribué manuellement.');
  const bot = await ctx.gateway.getBotMember();
  if (role.position >= bot.highestRolePosition) throw new HierarchyError('Ce rôle est au-dessus (ou égal) au rôle le plus haut du bot.');
  if (isHuman(actor)) {
    const me = await ctx.gateway.getMember(actor.discordUserId);
    if (!me) throw new NotFoundError('Acteur introuvable sur le serveur.');
    if (!me.isOwner && role.position >= me.highestRolePosition) throw new HierarchyError('Ce rôle est au-dessus (ou égal) à votre rôle le plus haut.');
  }
  if (dangerousPermissions(role.permissions).length > 0) {
    await requirePermission(ctx, actor, 'role.manage', { targetId: roleId });
  }
}

export async function addRole(
  ctx: ServiceContext,
  actor: Actor,
  input: { targetId: string; roleId: string; durationMs?: number; reason?: string },
): Promise<ActionResult> {
  if (input.durationMs !== undefined) validateDuration(input.durationMs, MAX_TEMP_BAN_MS, 'Rôle temporaire');
  const reason = cleanReason(input.reason, false);
  await guardMember(ctx, actor, 'member.role', input.targetId);
  await guardRole(ctx, actor, input.roleId);
  await ctx.gateway.addRole(input.targetId, input.roleId, reason);
  const sanction = await record(ctx, actor, 'ROLE', input.targetId, { reason, durationMs: input.durationMs, meta: { roleId: input.roleId, action: 'add' } });
  await audit(ctx, { actor, action: 'moderation.role.add', targetId: input.targetId, after: { roleId: input.roleId, durationMs: input.durationMs } });
  return { sanction };
}

export async function removeRole(
  ctx: ServiceContext,
  actor: Actor,
  input: { targetId: string; roleId: string; reason?: string },
): Promise<ActionResult> {
  const reason = cleanReason(input.reason, false);
  await guardMember(ctx, actor, 'member.role', input.targetId);
  await guardRole(ctx, actor, input.roleId);
  await ctx.gateway.removeRole(input.targetId, input.roleId, reason);
  const sanction = await record(ctx, actor, 'ROLE', input.targetId, { reason, meta: { roleId: input.roleId, action: 'remove' } });
  await audit(ctx, { actor, action: 'moderation.role.remove', targetId: input.targetId, after: { roleId: input.roleId } });
  return { sanction };
}

export async function disconnectVoice(ctx: ServiceContext, actor: Actor, input: { targetId: string; reason?: string }): Promise<ActionResult> {
  const reason = cleanReason(input.reason, false);
  await guardMember(ctx, actor, 'member.timeout', input.targetId);
  await ctx.gateway.disconnectVoice(input.targetId, reason);
  const sanction = await record(ctx, actor, 'VOICE_DISCONNECT', input.targetId, { reason });
  await audit(ctx, { actor, action: 'moderation.voice', targetId: input.targetId });
  return { sanction };
}

export async function sendDirectMessage(ctx: ServiceContext, actor: Actor, input: { targetId: string; content: string }): Promise<ActionResult> {
  await requirePermission(ctx, actor, 'member.dm', { targetId: input.targetId });
  const content = input.content.trim();
  if (!content) throw new ValidationError('Le message est vide.');
  if (content.length > MAX_DM) throw new ValidationError(`Le message ne doit pas dépasser ${MAX_DM} caractères.`);
  if (!(await ctx.gateway.getMember(input.targetId))) throw new NotFoundError('Membre introuvable sur le serveur.');
  if (!(await consumeDmBudget(ctx, actor))) {
    throw new ForbiddenError('Limite de messages privés atteinte pour ce modérateur. Réessayez plus tard.');
  }
  const delivered = await ctx.gateway.sendDm(input.targetId, { content });
  await audit(ctx, { actor, action: 'moderation.dm', targetId: input.targetId, meta: { delivered, length: content.length } });
  return { dmDelivered: delivered };
}

// ---------- actions sur les salons ----------

export async function purge(
  ctx: ServiceContext,
  actor: Actor,
  input: { channelId: string; count: number; userId?: string },
): Promise<ActionResult> {
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > 100) {
    throw new ValidationError('Le nombre de messages à supprimer doit être compris entre 1 et 100.');
  }
  await requirePermission(ctx, actor, 'message.purge', { targetId: input.channelId });
  const deleted = await ctx.gateway.purgeMessages(input.channelId, input.count, input.userId ? { userId: input.userId } : undefined);
  const sanction = await record(ctx, actor, 'PURGE', input.userId ?? input.channelId, { meta: { channelId: input.channelId, requested: input.count, deleted } });
  await audit(ctx, { actor, action: 'moderation.purge', targetId: input.channelId, after: { deleted } });
  return { sanction, deleted };
}

async function channelAction(
  ctx: ServiceContext,
  actor: Actor,
  channelId: string,
  type: 'LOCK' | 'UNLOCK' | 'SLOWMODE',
  run: () => Promise<void>,
  meta: Record<string, unknown> = {},
): Promise<ActionResult> {
  await requirePermission(ctx, actor, 'channel.manage', { targetId: channelId });
  await run();
  const sanction = await record(ctx, actor, type, channelId, { meta: { channelId, ...meta } });
  await audit(ctx, { actor, action: `moderation.${type.toLowerCase()}`, targetId: channelId, after: meta });
  return { sanction };
}

export function lockChannel(ctx: ServiceContext, actor: Actor, input: { channelId: string; reason?: string }): Promise<ActionResult> {
  return channelAction(ctx, actor, input.channelId, 'LOCK', () => ctx.gateway.setChannelLock(input.channelId, true, cleanReason(input.reason, false)));
}

export function unlockChannel(ctx: ServiceContext, actor: Actor, input: { channelId: string; reason?: string }): Promise<ActionResult> {
  return channelAction(ctx, actor, input.channelId, 'UNLOCK', () => ctx.gateway.setChannelLock(input.channelId, false, cleanReason(input.reason, false)));
}

export async function setSlowmode(ctx: ServiceContext, actor: Actor, input: { channelId: string; seconds: number }): Promise<ActionResult> {
  if (!Number.isInteger(input.seconds) || input.seconds < 0 || input.seconds > 21600) {
    throw new ValidationError('Le mode lent doit être compris entre 0 et 21600 secondes.');
  }
  return channelAction(ctx, actor, input.channelId, 'SLOWMODE', () => ctx.gateway.setSlowmode(input.channelId, input.seconds), { seconds: input.seconds });
}
