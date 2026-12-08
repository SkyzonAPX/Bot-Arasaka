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
  appearance: 'config.write',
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

/** Apparence du tableau de bord : lisible sans droit particulier (le thème s'applique aussi à la page de connexion). */
export async function getAppearance(ctx: ServiceContext): Promise<ModuleConfig<'appearance'>> {
  return loadModuleConfig(ctx, 'appearance');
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

/** Vérifie droits, schéma et références Discord ; ne modifie rien. */
async function prepareUpdate<M extends ModuleName>(
  ctx: ServiceContext,
  actor: Actor,
  name: M,
  patch: unknown,
): Promise<{ before: ModuleConfig<M>; next: ModuleConfig<M> }> {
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

  return { before, next };
}

async function commitUpdate<M extends ModuleName>(ctx: ServiceContext, actor: Actor, name: M, before: ModuleConfig<M>, next: ModuleConfig<M>): Promise<void> {
  const raw = await readRaw(ctx);
  const merged = { ...raw, [name]: next };
  await ctx.prisma.guildConfig.upsert({
    where: { guildId: ctx.guildId },
    create: { guildId: ctx.guildId, config: merged as Prisma.InputJsonObject },
    update: { config: merged as Prisma.InputJsonObject },
  });
  await audit(ctx, { actor, action: `config.update.${name}`, before, after: next });
  await ctx.bus.emit({ type: 'config.changed', guildId: ctx.guildId, at: ctx.now(), data: { module: name } });
}

export async function updateConfig<M extends ModuleName>(ctx: ServiceContext, actor: Actor, name: M, patch: unknown): Promise<ModuleConfig<M>> {
  const { before, next } = await prepareUpdate(ctx, actor, name, patch);
  await commitUpdate(ctx, actor, name, before, next);
  return next;
}

export const CONFIG_BUNDLE_VERSION = 1;
export interface ConfigBundle { version: number; exportedAt: string; modules: Partial<Record<ModuleName, unknown>> }

/** Sauvegarde de la configuration (aucun secret : uniquement des réglages et identifiants Discord). */
export async function exportConfig(ctx: ServiceContext, actor: Actor): Promise<ConfigBundle> {
  const modules = await getConfig(ctx, actor);
  await audit(ctx, { actor, action: 'config.export' });
  return { version: CONFIG_BUNDLE_VERSION, exportedAt: ctx.now().toISOString(), modules };
}

/**
 * Restaure une sauvegarde. Tous les modules sont validés (droits, schéma, salons et rôles existants) AVANT la moindre écriture :
 * une sauvegarde invalide ne modifie rien. `dryRun` renvoie seulement les modules qui changeraient.
 */
export async function importConfig(ctx: ServiceContext, actor: Actor, bundle: unknown, opts: { dryRun?: boolean } = {}): Promise<{ changed: ModuleName[]; unchanged: ModuleName[] }> {
  const b = bundle as Partial<ConfigBundle> | null;
  if (!b || typeof b !== 'object' || b.version !== CONFIG_BUNDLE_VERSION || typeof b.modules !== 'object' || b.modules === null) {
    throw new ValidationError('Fichier de sauvegarde invalide ou de version non prise en charge.');
  }
  const names = Object.keys(b.modules);
  const unknown = names.filter((n) => !(n in MODULE_SCHEMAS));
  if (unknown.length > 0) throw new ValidationError(`Modules inconnus dans la sauvegarde : ${unknown.join(', ')}.`);
  const prepared: { name: ModuleName; before: unknown; next: unknown }[] = [];
  const errors: string[] = [];
  for (const name of names as ModuleName[]) {
    try {
      const { before, next } = await prepareUpdate(ctx, actor, name, (b.modules as Record<string, unknown>)[name]);
      prepared.push({ name, before, next });
    } catch (e) {
      if (e instanceof ValidationError) errors.push(`${name} : ${e.message}`);
      else throw e;
    }
  }
  if (errors.length > 0) throw new ValidationError(`Sauvegarde refusée, rien n’a été modifié. ${errors.join(' | ')}`);
  const changed = prepared.filter((p) => JSON.stringify(p.before) !== JSON.stringify(p.next));
  if (!opts.dryRun) {
    for (const p of changed) await commitUpdate(ctx, actor, p.name, p.before as never, p.next as never);
    await audit(ctx, { actor, action: 'config.import', meta: { modules: changed.map((c) => c.name) } });
  }
  return { changed: changed.map((c) => c.name), unchanged: prepared.filter((p) => !changed.includes(p)).map((p) => p.name) };
}
