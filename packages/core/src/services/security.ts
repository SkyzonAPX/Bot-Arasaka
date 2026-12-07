import type { Prisma } from '@prisma/client';
import { PROTECTION_LEVELS, type ProtectionLevel, type SecurityConfig } from '@arasaka/shared';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';
import { assertBotCanActOn } from '../guards/targetGuard';
import { SlidingWindow } from '../security/window';
import { resolveAccess } from './access';
import { audit, requirePermission } from './audit';
import { loadModuleConfig } from './config';
import { recordLog } from './logging';
import * as moderation from './moderation';
import type { Page } from './sanctions';

const AUTOMOD: Actor = { source: 'automod', discordUserId: 'automod' };
const windows = new SlidingWindow();

/** Réinitialise les compteurs en mémoire (tests). */
export function resetSecurityWindows(): void {
  windows.clear();
}

export type SecurityLevel = 'info' | 'warning' | 'critical';

export async function getProtectionLevel(ctx: ServiceContext): Promise<ProtectionLevel> {
  const row = await ctx.prisma.protectionState.findUnique({ where: { guildId: ctx.guildId } });
  return (row?.level as ProtectionLevel | undefined) ?? 'normal';
}

/** Le niveau « renforcé » (et le verrouillage) divise les seuils par deux. */
function threshold(count: number, level: ProtectionLevel): number {
  return level === 'normal' ? count : Math.max(2, Math.ceil(count / 2));
}

/**
 * Enregistre un événement de sécurité et alerte le staff, au plus une fois par type et par période de refroidissement
 * (les déclenchements rapprochés ne créent ni événement ni alerte en double).
 */
async function raise(
  ctx: ServiceContext,
  cfg: SecurityConfig,
  input: { kind: string; level: SecurityLevel; summary: string; data?: Record<string, unknown>; dedupeKey?: string },
): Promise<boolean> {
  const since = new Date(ctx.now().getTime() - cfg.alertCooldownSec * 1000);
  const recent = await ctx.prisma.securityEvent.findFirst({
    where: { guildId: ctx.guildId, kind: input.kind, createdAt: { gte: since } },
    select: { id: true },
  });
  if (recent) return false;
  await ctx.prisma.securityEvent.create({
    data: {
      guildId: ctx.guildId, kind: input.kind, level: input.level, summary: input.summary.slice(0, 500),
      data: (input.data ?? {}) as Prisma.InputJsonObject, createdAt: ctx.now(),
    },
  });
  await ctx.bus.emit({ type: 'security.alert', guildId: ctx.guildId, at: ctx.now(), data: { kind: input.kind, level: input.level, summary: input.summary } });
  await recordLog(ctx, { category: 'anti_raid', summary: input.summary, data: { kind: input.kind, ...(input.data ?? {}) } });
  if (cfg.alertChannelId) {
    try {
      await ctx.gateway.sendMessage(cfg.alertChannelId, {
        embeds: [{ title: `Alerte sécurité — ${input.kind}`, description: input.summary, color: input.level === 'critical' ? 0xe5484d : 0xe5a50a, timestamp: ctx.now().toISOString() }],
      });
    } catch (error) {
      ctx.logger.warn({ err: error }, 'alerte de sécurité non envoyée dans le salon');
    }
  }
  return true;
}

/** Les actions automatiques épargnent le staff, le propriétaire, le bot et tout rang supérieur au bot. */
async function mayAutoAct(ctx: ServiceContext, userId: string): Promise<boolean> {
  if ((await resolveAccess(ctx, userId)).allowed) return false;
  try {
    await assertBotCanActOn(ctx.gateway, userId);
    return true;
  } catch {
    return false;
  }
}

async function autoAct(ctx: ServiceContext, userId: string, action: 'kick' | 'ban', reason: string): Promise<boolean> {
  if (!(await mayAutoAct(ctx, userId))) return false;
  try {
    if (action === 'kick') await moderation.kick(ctx, AUTOMOD, { targetId: userId, reason });
    else await moderation.ban(ctx, AUTOMOD, { targetId: userId, reason });
    return true;
  } catch (error) {
    ctx.logger.warn({ err: error, userId }, 'action anti-raid en échec');
    return false;
  }
}

export interface JoinInfo {
  id: string;
  username: string;
  accountCreatedAt: Date;
  isBot?: boolean;
}

export async function onMemberJoin(ctx: ServiceContext, member: JoinInfo): Promise<void> {
  const cfg = await loadModuleConfig(ctx, 'security');
  if (!cfg.enabled || member.isBot) return;
  const level = await getProtectionLevel(ctx);
  const now = ctx.now().getTime();

  const ageDays = (now - member.accountCreatedAt.getTime()) / 86_400_000;
  if (ageDays < cfg.newAccountMinAgeDays) {
    await raise(ctx, cfg, {
      kind: 'newAccount', level: 'info',
      summary: `Compte récent (${Math.floor(ageDays)} j) : <@${member.id}>`, data: { userId: member.id, ageDays },
    });
    if (cfg.autoActions.newAccountAction === 'kick') {
      await autoAct(ctx, member.id, 'kick', `Anti-raid : compte de moins de ${cfg.newAccountMinAgeDays} jour(s)`);
    }
  }

  const entries = windows.add(`${ctx.guildId}:join`, now, cfg.joinBurst.windowSec * 1000, member.id);
  if (entries.length >= threshold(cfg.joinBurst.count, level)) {
    const raised = await raise(ctx, cfg, {
      kind: 'joinBurst', level: 'critical',
      summary: `${entries.length} arrivées en ${cfg.joinBurst.windowSec} s`, data: { userIds: entries.map((e) => e.id) },
    });
    if (raised && cfg.autoActions.joinBurstAction !== 'none') {
      for (const e of entries) await autoAct(ctx, e.id, cfg.autoActions.joinBurstAction, 'Anti-raid : arrivées massives');
    }
  }
}

async function burst(ctx: ServiceContext, key: 'leaveBurst' | 'channelCreateBurst' | 'roleCreateBurst', kind: string, summary: (n: number) => string, id: string): Promise<void> {
  const cfg = await loadModuleConfig(ctx, 'security');
  if (!cfg.enabled) return;
  const level = await getProtectionLevel(ctx);
  const rule = cfg[key];
  const entries = windows.add(`${ctx.guildId}:${kind}`, ctx.now().getTime(), rule.windowSec * 1000, id);
  if (entries.length >= threshold(rule.count, level)) {
    await raise(ctx, cfg, { kind, level: 'warning', summary: summary(entries.length), data: { ids: entries.map((e) => e.id) } });
  }
}

export const onMemberLeave = (ctx: ServiceContext, userId: string) =>
  burst(ctx, 'leaveBurst', 'leaveBurst', (n) => `${n} départs rapprochés`, userId);
export const onChannelCreate = (ctx: ServiceContext, channelId: string) =>
  burst(ctx, 'channelCreateBurst', 'channelBurst', (n) => `${n} salons créés en peu de temps`, channelId);
export const onRoleCreate = (ctx: ServiceContext, roleId: string) =>
  burst(ctx, 'roleCreateBurst', 'roleBurst', (n) => `${n} rôles créés en peu de temps`, roleId);

export async function onPermissionChange(ctx: ServiceContext, input: { roleId: string; roleName: string; gained: string[] }): Promise<void> {
  const cfg = await loadModuleConfig(ctx, 'security');
  if (!cfg.enabled) return;
  const { dangerousPermissions } = await import('../permissions');
  const dangerous = dangerousPermissions(input.gained);
  if (dangerous.length === 0) return;
  await raise(ctx, cfg, {
    kind: 'permissionChange', level: 'critical',
    summary: `Le rôle « ${input.roleName} » a reçu des permissions sensibles : ${dangerous.join(', ')}`,
    data: { roleId: input.roleId, dangerous },
  });
}

export async function onMentionWave(ctx: ServiceContext, input: { userId: string; mentionCount: number; channelId: string }): Promise<void> {
  const cfg = await loadModuleConfig(ctx, 'security');
  if (!cfg.enabled) return;
  const level = await getProtectionLevel(ctx);
  if (input.mentionCount < threshold(cfg.mentionWave.minMentions, level)) return;
  await raise(ctx, cfg, {
    kind: 'mentionWave', level: 'warning',
    summary: `Vague de mentions (${input.mentionCount}) par <@${input.userId}> dans <#${input.channelId}>`, data: { ...input },
  });
}

// ---------- niveaux et verrouillage ----------

interface LockdownState {
  at: string;
  by: string;
  channels: { id: string; previous: 'allow' | 'deny' | 'neutral' }[];
}

export async function getSecurityOverview(ctx: ServiceContext, actor: Actor) {
  await requirePermission(ctx, actor, 'security.read');
  const [state, events] = await Promise.all([
    ctx.prisma.protectionState.findUnique({ where: { guildId: ctx.guildId } }),
    ctx.prisma.securityEvent.findMany({ where: { guildId: ctx.guildId }, orderBy: { createdAt: 'desc' }, take: 50 }),
  ]);
  const lockdown = state?.lockdown as LockdownState | null | undefined;
  return {
    level: (state?.level as ProtectionLevel | undefined) ?? 'normal',
    lockdown: lockdown ? { at: lockdown.at, by: lockdown.by, channelCount: lockdown.channels.length } : null,
    events,
  };
}

export async function listSecurityEvents(ctx: ServiceContext, actor: Actor, paging: { page: number; pageSize: number }): Promise<Page<Prisma.SecurityEventGetPayload<object>>> {
  await requirePermission(ctx, actor, 'security.read');
  const pageSize = Math.min(Math.max(paging.pageSize, 1), 100);
  const page = Math.max(paging.page, 0);
  const [items, total] = await Promise.all([
    ctx.prisma.securityEvent.findMany({ where: { guildId: ctx.guildId }, orderBy: { createdAt: 'desc' }, skip: page * pageSize, take: pageSize }),
    ctx.prisma.securityEvent.count({ where: { guildId: ctx.guildId } }),
  ]);
  return { items, total, page, pageSize };
}

export async function setProtectionLevel(ctx: ServiceContext, actor: Actor, level: ProtectionLevel): Promise<void> {
  if (!PROTECTION_LEVELS.includes(level)) throw new ValidationError('Niveau de protection inconnu.');
  if (level === 'lockdown') return lockdown(ctx, actor);
  await requirePermission(ctx, actor, 'security.write');
  const current = await ctx.prisma.protectionState.findUnique({ where: { guildId: ctx.guildId } });
  if (current?.level === 'lockdown') await liftLockdown(ctx, actor);
  await ctx.prisma.protectionState.upsert({
    where: { guildId: ctx.guildId },
    create: { guildId: ctx.guildId, level, updatedBy: actor.discordUserId },
    update: { level, updatedBy: actor.discordUserId },
  });
  await audit(ctx, { actor, action: 'security.level', before: { level: current?.level ?? 'normal' }, after: { level } });
}

/** Verrouille les salons non exemptés en mémorisant l'état précédent de chacun. */
export async function lockdown(ctx: ServiceContext, actor: Actor): Promise<void> {
  await requirePermission(ctx, actor, 'security.lockdown');
  const state = await ctx.prisma.protectionState.findUnique({ where: { guildId: ctx.guildId } });
  if (state?.level === 'lockdown') throw new ValidationError('Le verrouillage d’urgence est déjà actif.');
  const cfg = await loadModuleConfig(ctx, 'security');
  const channels = (await ctx.gateway.listChannels()).filter((c) => c.type === 'text' && !cfg.lockdownExemptChannelIds.includes(c.id));
  const saved: LockdownState = { at: ctx.now().toISOString(), by: actor.discordUserId, channels: [] };
  // L'état est persisté AVANT d'agir : un arrêt en cours de route reste restaurable.
  await ctx.prisma.protectionState.upsert({
    where: { guildId: ctx.guildId },
    create: { guildId: ctx.guildId, level: 'lockdown', lockdown: saved as unknown as Prisma.InputJsonObject, updatedBy: actor.discordUserId },
    update: { level: 'lockdown', lockdown: saved as unknown as Prisma.InputJsonObject, updatedBy: actor.discordUserId },
  });
  for (const channel of channels) {
    try {
      const previous = await ctx.gateway.getChannelSendState(channel.id);
      saved.channels.push({ id: channel.id, previous });
      await ctx.prisma.protectionState.update({ where: { guildId: ctx.guildId }, data: { lockdown: saved as unknown as Prisma.InputJsonObject } });
      if (previous !== 'deny') await ctx.gateway.setChannelSendState(channel.id, 'deny', 'Verrouillage d’urgence');
    } catch (error) {
      ctx.logger.warn({ err: error, channelId: channel.id }, 'salon non verrouillé');
    }
  }
  await audit(ctx, { actor, action: 'security.lockdown', meta: { channels: saved.channels.length } });
  await raise(ctx, { ...cfg, alertCooldownSec: 10 }, { kind: 'lockdown', level: 'critical', summary: `Verrouillage d’urgence activé par <@${actor.discordUserId}> (${saved.channels.length} salons)` });
}

/** Restaure exactement l'état de chaque salon mémorisé au verrouillage. */
export async function liftLockdown(ctx: ServiceContext, actor: Actor): Promise<void> {
  await requirePermission(ctx, actor, 'security.lockdown');
  const state = await ctx.prisma.protectionState.findUnique({ where: { guildId: ctx.guildId } });
  if (state?.level !== 'lockdown') throw new ValidationError('Aucun verrouillage d’urgence actif.');
  const saved = state.lockdown as unknown as LockdownState | null;
  let failed = 0;
  for (const channel of saved?.channels ?? []) {
    try {
      await ctx.gateway.setChannelSendState(channel.id, channel.previous, 'Fin du verrouillage d’urgence');
    } catch (error) {
      failed += 1;
      ctx.logger.warn({ err: error, channelId: channel.id }, 'salon non restauré');
    }
  }
  await ctx.prisma.protectionState.update({ where: { guildId: ctx.guildId }, data: { level: 'normal', lockdown: undefined, updatedBy: actor.discordUserId } });
  await ctx.prisma.$executeRaw`UPDATE "ProtectionState" SET "lockdown" = NULL WHERE "guildId" = ${ctx.guildId}`;
  await audit(ctx, { actor, action: 'security.lockdown.lift', meta: { channels: saved?.channels.length ?? 0, failed } });
}
