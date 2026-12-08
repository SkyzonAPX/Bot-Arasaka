import type { Prisma } from '@prisma/client';
import { MODULE_NAMES, MODULE_SCHEMAS, type ModuleName } from '@arasaka/shared';
import type { z } from 'zod';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';
import type { PermissionKey } from '../permissions';
import { audit, requirePermission } from './audit';

export type ModuleConfig<M extends ModuleName> = z.infer<(typeof MODULE_SCHEMAS)[M]>;
export type GuildConfigDto = { [M in ModuleName]: ModuleConfig<M> };

const WRITE_PERMISSION: Record<ModuleName, PermissionKey> = {
  moderation: 'config.write',
  logging: 'config.write',
  bot: 'bot.settings',
  roles: 'config.write',
  automod: 'automod.write',
  security: 'security.write',
  tickets: 'ticket.manage',
  messages: 'messages.manage',
  automations: 'audit.settings',
};

type Json = Record<string, unknown>;

async function readRaw(ctx: ServiceContext): Promise<Json> {
  const row = await ctx.prisma.guildConfig.findUnique({ where: { guildId: ctx.guildId }, select: { config: true } });
  return (row?.config ?? {}) as Json;
}

/** Configuration d'un module : valeurs par défaut si absente, ou si la valeur stockée est invalide. */
export async function loadModuleConfig<M extends ModuleName>(ctx: ServiceContext, name: M): Promise<ModuleConfig<M>> {
  const raw = (await readRaw(ctx))[name];
  const schema = MODULE_SCHEMAS[name] as unknown as z.ZodType<ModuleConfig<M>>;
  const parsed = schema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  ctx.logger.warn({ module: name, issues: parsed.error.issues.length }, 'configuration invalide, valeurs par défaut utilisées');
  return schema.parse({});
}

export async function getConfig(ctx: ServiceContext, actor: Actor): Promise<GuildConfigDto> {
  await requirePermission(ctx, actor, 'config.read');
  const entries = await Promise.all(MODULE_NAMES.map(async (m) => [m, await loadModuleConfig(ctx, m)] as const));
  return Object.fromEntries(entries) as GuildConfigDto;
}

/** Identifiants de salons et de rôles référencés par une configuration (vérifiés auprès de Discord). */
function references(name: ModuleName, value: unknown): { channels: string[]; roles: string[] } {
  const out = { channels: [] as string[], roles: [] as string[] };
  if (name === 'logging') {
    const v = value as { channels: Record<string, string>; ignoredChannelIds: string[] };
    out.channels.push(...Object.values(v.channels), ...v.ignoredChannelIds);
  }
  if (name === 'security') {
    const v = value as { alertChannelId: string | null; lockdownExemptChannelIds: string[] };
    if (v.alertChannelId) out.channels.push(v.alertChannelId);
    out.channels.push(...v.lockdownExemptChannelIds);
  }
  if (name === 'tickets') {
    const v = value as { panelChannelId: string | null; logChannelId: string | null };
    out.channels.push(...[v.panelChannelId, v.logChannelId].filter((c): c is string => !!c));
  }
  if (name === 'messages') {
    const v = value as { welcome: { channelId: string | null }; leave: { channelId: string | null } };
    out.channels.push(...[v.welcome.channelId, v.leave.channelId].filter((c): c is string => !!c));
  }
  if (name === 'automations') {
    const v = value as { alertChannelId: string | null; weeklyReport?: { channelId: string | null } };
    if (v.alertChannelId) out.channels.push(v.alertChannelId);
    if (v.weeklyReport?.channelId) out.channels.push(v.weeklyReport.channelId);
  }
  if (name === 'roles') {
    const v = value as { joinRoleIds: string[]; conditionalRoles: { roleId: string }[] };
    out.roles.push(...v.joinRoleIds, ...v.conditionalRoles.map((c) => c.roleId));
  }
  return out;
}

/** Garde-fou : les modules désactivés refusent proprement leurs opérations. */
export async function assertModuleEnabled(ctx: ServiceContext, name: 'logging' | 'roles' | 'automod' | 'security' | 'tickets' | 'messages'): Promise<void> {
  const cfg = await loadModuleConfig(ctx, name);
  if (!cfg.enabled) throw new ValidationError('Ce module est désactivé dans la configuration.');
}

export async function updateConfig<M extends ModuleName>(
  ctx: ServiceContext,
  actor: Actor,
  name: M,
  patch: unknown,
): Promise<ModuleConfig<M>> {
  if (!(name in MODULE_SCHEMAS)) throw new ValidationError('Module inconnu.');
  await requirePermission(ctx, actor, WRITE_PERMISSION[name]);
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    throw new ValidationError('La configuration doit être un objet.');
  }
  const before = await loadModuleConfig(ctx, name);
  const schema = MODULE_SCHEMAS[name] as unknown as z.ZodType<ModuleConfig<M>>;
  const parsed = schema.safeParse({ ...(before as Json), ...(patch as Json) });
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'valeur'} : ${i.message}`).join(' ; ');
    throw new ValidationError(`Configuration invalide — ${detail}`);
  }
  const next = parsed.data;

  const refs = references(name, next);
  if (refs.channels.length > 0) {
    const known = new Set((await ctx.gateway.listChannels()).map((c) => c.id));
    const missing = [...new Set(refs.channels)].filter((id) => !known.has(id));
    if (missing.length > 0) throw new ValidationError(`Salon introuvable sur Discord : ${missing.join(', ')}.`);
  }
  if (refs.roles.length > 0) {
    const known = new Set((await ctx.gateway.listRoles()).map((r) => r.id));
    const missing = [...new Set(refs.roles)].filter((id) => !known.has(id));
    if (missing.length > 0) throw new ValidationError(`Rôle introuvable sur Discord : ${missing.join(', ')}.`);
  }

  const raw = await readRaw(ctx);
  const merged = { ...raw, [name]: next };
  await ctx.prisma.guildConfig.upsert({
    where: { guildId: ctx.guildId },
    create: { guildId: ctx.guildId, config: merged as Prisma.InputJsonObject },
    update: { config: merged as Prisma.InputJsonObject },
  });
  await audit(ctx, { actor, action: `config.update.${name}`, before, after: next });
  await ctx.bus.emit({ type: 'config.changed', guildId: ctx.guildId, at: ctx.now(), data: { module: name } });
  return next;
}
