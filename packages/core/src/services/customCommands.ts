import type { CustomCommand, Prisma } from '@prisma/client';
import {
  CUSTOM_COMMAND_LIMITS,
  customCommandBodySchema,
  type CommandAction,
  type CommandOption,
  type CustomCommandBody,
} from '@arasaka/shared';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';
import { runScript, ScriptError } from './commandSandbox';
import { assertAssignable } from './rolePanels';

/*
 * Commandes personnalisées. Deux familles :
 *  - « actions » : suite d'étapes simples (réponse, message dans un salon, MP, rôle) ;
 *  - « script »  : JavaScript exécuté en bac à sable (voir commandSandbox.ts).
 * Dans les deux cas, les effets ne concernent que le membre qui lance la commande, et les rôles
 * attribuables sont soumis aux mêmes garde-fous que les panneaux de rôles.
 */

export interface CustomCommandView extends Omit<CustomCommand, 'options' | 'actions' | 'allowedRoleIds'> {
  options: CommandOption[];
  actions: CommandAction[];
  allowedRoleIds: string[];
}

const asView = (c: CustomCommand): CustomCommandView => ({
  ...c,
  options: c.options as unknown as CommandOption[],
  actions: c.actions as unknown as CommandAction[],
  allowedRoleIds: c.allowedRoleIds as unknown as string[],
});

async function grants(ctx: ServiceContext, actor: Actor) {
  return ctx.grantsFor(actor);
}

// ---------- administration (tableau de bord) ----------

export async function listCustomCommands(ctx: ServiceContext, actor: Actor): Promise<CustomCommandView[]> {
  const g = await grants(ctx, actor);
  if (!g.has('command.manage') && !g.has('command.script')) await requirePermission(ctx, actor, 'command.manage');
  const rows = await ctx.prisma.customCommand.findMany({ where: { guildId: ctx.guildId }, orderBy: { name: 'asc' } });
  const canSeeScripts = g.has('command.script');
  return rows.map((r) => asView(canSeeScripts ? r : { ...r, script: r.script ? '' : null }));
}

async function validateBody(ctx: ServiceContext, body: CustomCommandBody): Promise<void> {
  if (body.kind !== 'actions') return;
  const roles = new Map((await ctx.gateway.listRoles()).map((r) => [r.id, r]));
  const channels = new Set((await ctx.gateway.listChannels()).map((c) => c.id));
  for (const a of body.actions) {
    if (a.type === 'add_role' || a.type === 'remove_role') await assertAssignable(ctx, roles.get(a.roleId), a.roleId);
    if (a.type === 'send_message' && !channels.has(a.channelId)) throw new ValidationError(`Le salon ${a.channelId} n’existe pas.`);
  }
  for (const id of body.allowedRoleIds) if (!roles.has(id)) throw new ValidationError(`Le rôle autorisé ${id} n’existe pas.`);
}

/** Crée (id absent) ou modifie une commande. Toute commande de type script exige `command.script`, avant ET après modification. */
export async function saveCustomCommand(ctx: ServiceContext, actor: Actor, id: string | null, input: unknown): Promise<CustomCommandView> {
  const parsed = customCommandBodySchema.safeParse(input);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Commande invalide.');
  const body = parsed.data;
  const existing = id ? await ctx.prisma.customCommand.findFirst({ where: { id, guildId: ctx.guildId } }) : null;
  if (id && !existing) throw new NotFoundError('Commande introuvable.');

  await requirePermission(ctx, actor, 'command.manage');
  if (body.kind === 'script' || existing?.kind === 'script') await requirePermission(ctx, actor, 'command.script');
  if (!existing && (await ctx.prisma.customCommand.count({ where: { guildId: ctx.guildId } })) >= CUSTOM_COMMAND_LIMITS.commands) {
    throw new ValidationError(`Limite de ${CUSTOM_COMMAND_LIMITS.commands} commandes personnalisées atteinte.`);
  }
  await validateBody(ctx, body);

  const duplicate = await ctx.prisma.customCommand.findFirst({ where: { guildId: ctx.guildId, name: body.name, NOT: id ? { id } : undefined } });
  if (duplicate) throw new ValidationError(`Une commande « ${body.name} » existe déjà.`);

  const data = {
    name: body.name,
    description: body.description,
    kind: body.kind,
    options: body.options as unknown as Prisma.InputJsonArray,
    actions: (body.kind === 'actions' ? body.actions : []) as unknown as Prisma.InputJsonArray,
    script: body.kind === 'script' ? body.script : null,
    allowedRoleIds: body.allowedRoleIds as unknown as Prisma.InputJsonArray,
    cooldownSeconds: body.cooldownSeconds,
    ephemeral: body.ephemeral,
    enabled: body.enabled,
    ...(existing ? { lastError: null } : {}),
  };
  const saved = existing
    ? await ctx.prisma.customCommand.update({ where: { id: existing.id }, data: { ...data, updatedBy: actor.discordUserId } })
    : await ctx.prisma.customCommand.create({ data: { ...data, guildId: ctx.guildId, createdBy: actor.discordUserId } });
  await audit(ctx, {
    actor,
    action: existing ? 'customcommand.update' : 'customcommand.create',
    targetId: saved.id,
    meta: { name: saved.name, kind: saved.kind, enabled: saved.enabled, scriptLength: saved.script?.length ?? 0 },
  });
  return asView(saved);
}

export async function setCustomCommandEnabled(ctx: ServiceContext, actor: Actor, id: string, enabled: boolean): Promise<CustomCommandView> {
  await requirePermission(ctx, actor, 'command.manage');
  const existing = await ctx.prisma.customCommand.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!existing) throw new NotFoundError('Commande introuvable.');
  const saved = await ctx.prisma.customCommand.update({ where: { id }, data: { enabled, updatedBy: actor.discordUserId } });
  await audit(ctx, { actor, action: 'customcommand.toggle', targetId: id, meta: { name: saved.name, enabled } });
  return asView(saved);
}

export async function deleteCustomCommand(ctx: ServiceContext, actor: Actor, id: string): Promise<void> {
  await requirePermission(ctx, actor, 'command.manage');
  const existing = await ctx.prisma.customCommand.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!existing) throw new NotFoundError('Commande introuvable.');
  await ctx.prisma.customCommand.delete({ where: { id } });
  await audit(ctx, { actor, action: 'customcommand.delete', targetId: id, meta: { name: existing.name, kind: existing.kind } });
}

/** Commandes à publier sur Discord (sans contrôle d'accès : appelé par le serveur lui-même). */
export async function enabledCustomCommands(ctx: Pick<ServiceContext, 'prisma' | 'guildId'>): Promise<Pick<CustomCommandView, 'name' | 'description' | 'options'>[]> {
  const rows = await ctx.prisma.customCommand.findMany({ where: { guildId: ctx.guildId, enabled: true }, orderBy: { name: 'asc' } });
  return rows.map((r) => ({ name: r.name, description: r.description, options: r.options as unknown as CommandOption[] }));
}

// ---------- exécution ----------

export interface CustomCommandInvocation {
  name: string;
  userId: string;
  channelId: string | null;
  /** Valeurs brutes des options : texte, nombre, booléen, ou identifiant (membre, salon, rôle). */
  options: Record<string, string | number | boolean>;
}

export interface CustomCommandResult {
  content: string;
  ephemeral: boolean;
}

const cooldowns = new Map<string, number>();
const MAX_REPLY = 2000;

/** Visibilité d'une commande (pour répondre en différé du bon type) ; `null` si elle n'existe pas ou est désactivée. */
export async function customCommandMeta(ctx: Pick<ServiceContext, 'prisma' | 'guildId'>, name: string): Promise<{ ephemeral: boolean } | null> {
  return ctx.prisma.customCommand.findFirst({ where: { guildId: ctx.guildId, name, enabled: true }, select: { ephemeral: true } });
}

function render(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-z0-9_.-]{1,40})\}/gi, (whole, key: string) => vars[key.toLowerCase()] ?? whole);
}

function mentionFor(type: CommandOption['type'], value: string | number | boolean): string {
  if (type === 'user') return `<@${String(value)}>`;
  if (type === 'channel') return `<#${String(value)}>`;
  if (type === 'role') return `<@&${String(value)}>`;
  return String(value);
}

const clip = (s: string) => (s.length > MAX_REPLY ? `${s.slice(0, MAX_REPLY - 1)}…` : s);

/** Exécute une commande personnalisée pour un membre. Les erreurs `AppError` sont montrées telles quelles à l'utilisateur. */
export async function executeCustomCommand(ctx: ServiceContext, call: CustomCommandInvocation): Promise<CustomCommandResult> {
  const row = await ctx.prisma.customCommand.findFirst({ where: { guildId: ctx.guildId, name: call.name } });
  if (!row || !row.enabled) throw new NotFoundError('Cette commande n’existe plus ou est désactivée.');
  const cmd = asView(row);

  const member = await ctx.gateway.getMember(call.userId);
  if (!member) throw new NotFoundError('Membre introuvable sur le serveur.');
  if (cmd.allowedRoleIds.length > 0 && !member.isOwner && !cmd.allowedRoleIds.some((r) => member.roleIds.includes(r))) {
    throw new ForbiddenError('Vous n’avez pas le rôle requis pour utiliser cette commande.');
  }
  if (cmd.cooldownSeconds > 0) {
    const key = `${cmd.id}:${call.userId}`;
    const last = cooldowns.get(key) ?? 0;
    const wait = Math.ceil((last + cmd.cooldownSeconds * 1000 - ctx.now().getTime()) / 1000);
    if (wait > 0) throw new ValidationError(`Patientez encore ${wait} s avant de réutiliser cette commande.`);
    cooldowns.set(key, ctx.now().getTime());
  }

  const guild = await ctx.gateway.getGuild();
  const vars: Record<string, string> = {
    user: `<@${member.id}>`,
    username: member.displayName,
    server: guild.name,
    members: String(guild.memberCount),
  };
  for (const o of cmd.options) {
    const v = call.options[o.name];
    if (v !== undefined) vars[`opt.${o.name}`] = mentionFor(o.type, v);
  }

  const replies: string[] = [];
  const roleOp = async (add: boolean, roleId: string) => {
    const role = (await ctx.gateway.listRoles()).find((r) => r.id === roleId);
    await assertAssignable(ctx, role, roleId);
    if (add) await ctx.gateway.addRole(member.id, roleId, `Commande /${cmd.name}`);
    else await ctx.gateway.removeRole(member.id, roleId, `Commande /${cmd.name}`);
  };
  const sendTo = async (channelId: string, text: string) => {
    if (!(await ctx.gateway.listChannels()).some((c) => c.id === channelId && c.type !== 'category')) throw new ValidationError('Salon introuvable.');
    await ctx.gateway.sendMessage(channelId, { content: clip(text) });
  };

  try {
    if (cmd.kind === 'actions') {
      for (const a of cmd.actions) {
        if (a.type === 'reply') replies.push(render(a.content, vars));
        else if (a.type === 'random_reply') replies.push(render(a.choices[Math.floor(Math.random() * a.choices.length)] ?? '', vars));
        else if (a.type === 'send_message') await sendTo(a.channelId, render(a.content, vars));
        else if (a.type === 'dm') await ctx.gateway.sendDm(member.id, { content: clip(render(a.content, vars)) });
        else await roleOp(a.type === 'add_role', a.roleId);
      }
    } else {
      let calls = 0;
      const returned = await runScript(
        {
          code: cmd.script ?? '',
          data: {
            user: { id: member.id, username: member.username, displayName: member.displayName, roleIds: member.roleIds, isBot: member.isBot },
            options: call.options,
            guild: { id: guild.id, name: guild.name, memberCount: guild.memberCount },
            channelId: call.channelId,
          },
        },
        async (fn, args) => {
          calls += 1;
          const str = (v: unknown, label: string): string => {
            if (typeof v !== 'string' || v.length === 0) throw new Error(`${label} : texte attendu.`);
            return v;
          };
          if (fn === 'reply') {
            const v = args[0];
            replies.push(clip(typeof v === 'string' ? v : typeof v === 'object' && v !== null && typeof (v as { content?: unknown }).content === 'string' ? (v as { content: string }).content : ''));
            return undefined;
          }
          if (fn === 'send') return void (await sendTo(str(args[0], 'Salon'), str(args[1], 'Message')));
          if (fn === 'dm') return void (await ctx.gateway.sendDm(member.id, { content: clip(str(args[0], 'Message')) }));
          if (fn === 'addRole') return void (await roleOp(true, str(args[0], 'Rôle')));
          if (fn === 'removeRole') return void (await roleOp(false, str(args[0], 'Rôle')));
          if (fn === 'getMember') {
            const m = await ctx.gateway.getMember(str(args[0], 'Membre'));
            return m ? { id: m.id, username: m.username, displayName: m.displayName, roleIds: m.roleIds, isBot: m.isBot, joinedAt: m.joinedAt?.toISOString() ?? null } : null;
          }
          throw new Error(`Fonction inconnue : ${fn} (${calls}).`);
        },
      );
      if (replies.length === 0 && returned.trim()) replies.push(clip(returned));
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur inconnue.';
    await ctx.prisma.customCommand.update({ where: { id: cmd.id }, data: { lastError: message.slice(0, 500), lastUsedAt: ctx.now() } });
    if (error instanceof ScriptError) throw new ValidationError('Cette commande a rencontré une erreur. Prévenez un administrateur.');
    throw error;
  }

  await ctx.prisma.customCommand.update({ where: { id: cmd.id }, data: { useCount: { increment: 1 }, lastUsedAt: ctx.now(), lastError: null } });
  return { content: clip(replies.join('\n').trim()) || '✅ Fait.', ephemeral: cmd.ephemeral };
}
