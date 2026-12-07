import type { Prisma, ScheduledMessage, EmbedTemplate } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import type { EmbedPayload, GatewayMember } from '../ports/discordGateway';
import { audit, requirePermission } from './audit';
import { loadModuleConfig } from './config';
import { cancelScheduled, schedule, type JobRegistry } from './scheduler';

export const EMBED_LIMITS = { title: 256, description: 4096, fields: 25, fieldName: 256, fieldValue: 1024, footer: 2048, author: 256, total: 6000, content: 2000 } as const;

// ---------- validation ----------

function httpsUrl(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new ValidationError(`${label} : URL invalide.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError(`${label} : URL invalide.`);
  }
  if (url.protocol !== 'https:') throw new ValidationError(`${label} : seules les URL https sont autorisées.`);
  return url.toString();
}

function text(value: unknown, max: number, label: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new ValidationError(`${label} : texte attendu.`);
  if (value.length > max) throw new ValidationError(`${label} : ${max} caractères maximum.`);
  return value;
}

/** Valide et normalise un embed selon les limites de Discord. Toute URL doit être en https. */
export function validateEmbed(input: unknown): EmbedPayload {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new ValidationError('Embed invalide.');
  const e = input as Record<string, unknown>;
  const sub = (v: unknown): Record<string, unknown> | undefined => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : undefined);
  const out: EmbedPayload = {};
  let total = 0;
  const count = (s: string | undefined) => { total += s?.length ?? 0; };

  const title = text(e.title, EMBED_LIMITS.title, 'Titre');
  if (title) { out.title = title; count(title); }
  const description = text(e.description, EMBED_LIMITS.description, 'Description');
  if (description) { out.description = description; count(description); }
  const url = httpsUrl(e.url, 'Lien du titre');
  if (url) out.url = url;
  if (e.color !== undefined && e.color !== null) {
    const color = e.color;
    if (typeof color !== 'number' || !Number.isInteger(color) || color < 0 || color > 0xffffff) throw new ValidationError('Couleur invalide.');
    out.color = color;
  }
  if (e.fields !== undefined) {
    if (!Array.isArray(e.fields) || e.fields.length > EMBED_LIMITS.fields) throw new ValidationError(`Un embed contient ${EMBED_LIMITS.fields} champs au maximum.`);
    out.fields = (e.fields as Record<string, unknown>[]).map((f, i) => {
      const name = text(f.name, EMBED_LIMITS.fieldName, `Champ ${i + 1} (nom)`);
      const value = text(f.value, EMBED_LIMITS.fieldValue, `Champ ${i + 1} (valeur)`);
      if (!name || !value) throw new ValidationError(`Champ ${i + 1} : nom et valeur obligatoires.`);
      count(name); count(value);
      return { name, value, ...(f.inline === true ? { inline: true } : {}) };
    });
  }
  const footer = sub(e.footer);
  if (footer) {
    const t = text(footer.text, EMBED_LIMITS.footer, 'Pied de page');
    if (!t) throw new ValidationError('Pied de page : texte obligatoire.');
    count(t);
    const icon = httpsUrl(footer.iconUrl, 'Icône du pied de page');
    out.footer = { text: t, ...(icon ? { iconUrl: icon } : {}) };
  }
  const authorIn = sub(e.author);
  if (authorIn) {
    const n = text(authorIn.name, EMBED_LIMITS.author, 'Auteur');
    if (!n) throw new ValidationError('Auteur : nom obligatoire.');
    count(n);
    const icon = httpsUrl(authorIn.iconUrl, 'Icône de l’auteur');
    const link = httpsUrl(authorIn.url, 'Lien de l’auteur');
    out.author = { name: n, ...(icon ? { iconUrl: icon } : {}), ...(link ? { url: link } : {}) };
  }
  const image = httpsUrl(sub(e.image)?.url, 'Image');
  if (image) out.image = { url: image };
  const thumb = httpsUrl(sub(e.thumbnail)?.url, 'Miniature');
  if (thumb) out.thumbnail = { url: thumb };
  if (e.timestamp) {
    if (typeof e.timestamp !== 'string' || Number.isNaN(Date.parse(e.timestamp))) throw new ValidationError('Horodatage invalide.');
    out.timestamp = new Date(e.timestamp).toISOString();
  }
  if (total > EMBED_LIMITS.total) throw new ValidationError(`Un embed ne peut pas dépasser ${EMBED_LIMITS.total} caractères au total (actuellement ${total}).`);
  if (!out.title && !out.description && !out.fields?.length && !out.image && !out.thumbnail && !out.author) throw new ValidationError('Un embed doit contenir du contenu.');
  return out;
}

function validateContent(content: string | null | undefined): string | undefined {
  if (content === undefined || content === null || content === '') return undefined;
  if (content.length > EMBED_LIMITS.content) throw new ValidationError(`Le message ne doit pas dépasser ${EMBED_LIMITS.content} caractères.`);
  return content;
}

// ---------- variables ----------

/** Neutralise les mentions de masse et mentions brutes dans une valeur issue d'un utilisateur. */
export function neutralizeMentions(value: string): string {
  return value.replace(/@(everyone|here)/gi, '@\u200b$1').replace(/<@[&!]?(\d+)>/g, '<\u200b@$1>');
}

export function renderVariables(template: string, vars: { userId: string; username: string; server: string; memberCount: number }): string {
  return template
    .replaceAll('{user}', `<@${vars.userId}>`)
    .replaceAll('{username}', neutralizeMentions(vars.username))
    .replaceAll('{server}', neutralizeMentions(vars.server))
    .replaceAll('{memberCount}', String(vars.memberCount));
}

// ---------- envoi et édition ----------

export interface MessageInput {
  channelId: string;
  content?: string | null | undefined;
  embed?: unknown;
}

function buildPayload(input: { content?: string | null | undefined; embed?: unknown }) {
  const content = validateContent(input.content);
  const embed = input.embed ? validateEmbed(input.embed) : undefined;
  if (!content && !embed) throw new ValidationError('Le message est vide.');
  return { ...(content ? { content } : {}), ...(embed ? { embeds: [embed] } : {}) };
}

/** Les mentions de masse ne sont jamais autorisées : la passerelle n'active aucune mention par défaut. */
export async function sendEmbed(ctx: ServiceContext, actor: Actor, input: MessageInput): Promise<{ messageId: string }> {
  await requirePermission(ctx, actor, 'messages.manage', { targetId: input.channelId });
  const payload = buildPayload(input);
  const sent = await ctx.gateway.sendMessage(input.channelId, payload);
  await audit(ctx, { actor, action: 'message.send', targetId: input.channelId, meta: { messageId: sent.id } });
  return { messageId: sent.id };
}

export async function editBotMessage(ctx: ServiceContext, actor: Actor, input: MessageInput & { messageId: string }): Promise<void> {
  await requirePermission(ctx, actor, 'messages.manage', { targetId: input.channelId });
  const payload = buildPayload(input);
  const author = await ctx.gateway.getMessageAuthorId(input.channelId, input.messageId);
  if (author === null) throw new NotFoundError('Message introuvable.');
  const bot = await ctx.gateway.getBotMember();
  if (author !== bot.id) throw new ValidationError('Seuls les messages envoyés par le bot peuvent être modifiés.');
  await ctx.gateway.editMessage(input.channelId, input.messageId, payload);
  await audit(ctx, { actor, action: 'message.edit', targetId: input.channelId, meta: { messageId: input.messageId } });
}

// ---------- modèles d'embed ----------

export async function listTemplates(ctx: ServiceContext, actor: Actor): Promise<EmbedTemplate[]> {
  await requirePermission(ctx, actor, 'messages.manage');
  return ctx.prisma.embedTemplate.findMany({ where: { guildId: ctx.guildId }, orderBy: { name: 'asc' } });
}

export async function saveTemplate(ctx: ServiceContext, actor: Actor, input: { name: string; embed: unknown }): Promise<EmbedTemplate> {
  await requirePermission(ctx, actor, 'messages.manage');
  const name = input.name.trim();
  if (!name || name.length > 60) throw new ValidationError('Nom de modèle invalide (1 à 60 caractères).');
  const embed = validateEmbed(input.embed) as unknown as Prisma.InputJsonObject;
  const saved = await ctx.prisma.embedTemplate.upsert({
    where: { guildId_name: { guildId: ctx.guildId, name } },
    create: { guildId: ctx.guildId, name, embed, createdBy: actor.discordUserId },
    update: { embed },
  });
  await audit(ctx, { actor, action: 'message.template.save', meta: { name } });
  return saved;
}

export async function deleteTemplate(ctx: ServiceContext, actor: Actor, id: string): Promise<void> {
  await requirePermission(ctx, actor, 'messages.manage');
  const res = await ctx.prisma.embedTemplate.deleteMany({ where: { id, guildId: ctx.guildId } });
  if (res.count === 0) throw new NotFoundError('Modèle introuvable.');
  await audit(ctx, { actor, action: 'message.template.delete', meta: { id } });
}

// ---------- annonces programmées ----------

const jobKey = (id: string, runAt: Date) => `msg:${id}:${runAt.getTime()}`;

export async function listScheduled(ctx: ServiceContext, actor: Actor): Promise<ScheduledMessage[]> {
  await requirePermission(ctx, actor, 'messages.manage');
  return ctx.prisma.scheduledMessage.findMany({ where: { guildId: ctx.guildId }, orderBy: { runAt: 'asc' }, take: 200 });
}

export async function scheduleMessage(ctx: ServiceContext, actor: Actor, input: MessageInput & { runAt: Date }): Promise<ScheduledMessage> {
  await requirePermission(ctx, actor, 'messages.manage', { targetId: input.channelId });
  buildPayload(input);
  if (input.runAt.getTime() <= ctx.now().getTime()) throw new ValidationError('La date d’envoi doit être dans le futur.');
  const row = await ctx.prisma.scheduledMessage.create({
    data: {
      guildId: ctx.guildId, channelId: input.channelId, content: validateContent(input.content) ?? null,
      embed: input.embed ? (validateEmbed(input.embed) as unknown as Prisma.InputJsonObject) : undefined,
      runAt: input.runAt, createdBy: actor.discordUserId,
    },
  });
  await schedule(ctx, { type: 'message.send', runAt: row.runAt, payload: { id: row.id }, dedupeKey: jobKey(row.id, row.runAt) });
  await audit(ctx, { actor, action: 'message.schedule', targetId: input.channelId, meta: { id: row.id, runAt: row.runAt.toISOString() } });
  return row;
}

async function getPending(ctx: ServiceContext, id: string): Promise<ScheduledMessage> {
  const row = await ctx.prisma.scheduledMessage.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!row) throw new NotFoundError('Annonce introuvable.');
  if (row.sentAt) throw new ValidationError('Cette annonce a déjà été envoyée.');
  return row;
}

export async function updateScheduledMessage(
  ctx: ServiceContext, actor: Actor, id: string,
  patch: { channelId?: string; content?: string | null; embed?: unknown; runAt?: Date },
): Promise<ScheduledMessage> {
  await requirePermission(ctx, actor, 'messages.manage');
  const before = await getPending(ctx, id);
  const next = {
    content: patch.content !== undefined ? patch.content : before.content,
    embed: patch.embed !== undefined ? patch.embed : before.embed,
  };
  buildPayload(next);
  const runAt = patch.runAt ?? before.runAt;
  if (patch.runAt && runAt.getTime() <= ctx.now().getTime()) throw new ValidationError('La date d’envoi doit être dans le futur.');
  await cancelScheduled(ctx, jobKey(id, before.runAt));
  const row = await ctx.prisma.scheduledMessage.update({
    where: { id },
    data: {
      channelId: patch.channelId ?? before.channelId,
      content: validateContent(next.content) ?? null,
      embed: next.embed ? (validateEmbed(next.embed) as unknown as Prisma.InputJsonObject) : undefined,
      runAt,
    },
  });
  if (row.enabled) await schedule(ctx, { type: 'message.send', runAt, payload: { id }, dedupeKey: jobKey(id, runAt) });
  await audit(ctx, { actor, action: 'message.schedule.update', meta: { id } });
  return row;
}

export async function setScheduledEnabled(ctx: ServiceContext, actor: Actor, id: string, enabled: boolean): Promise<ScheduledMessage> {
  await requirePermission(ctx, actor, 'messages.manage');
  const before = await getPending(ctx, id);
  const row = await ctx.prisma.scheduledMessage.update({ where: { id }, data: { enabled } });
  if (enabled) await schedule(ctx, { type: 'message.send', runAt: before.runAt, payload: { id }, dedupeKey: jobKey(id, before.runAt) });
  else await cancelScheduled(ctx, jobKey(id, before.runAt));
  await audit(ctx, { actor, action: enabled ? 'message.schedule.enable' : 'message.schedule.disable', meta: { id } });
  return row;
}

export async function deleteScheduled(ctx: ServiceContext, actor: Actor, id: string): Promise<void> {
  await requirePermission(ctx, actor, 'messages.manage');
  const row = await ctx.prisma.scheduledMessage.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!row) throw new NotFoundError('Annonce introuvable.');
  await cancelScheduled(ctx, jobKey(id, row.runAt));
  await ctx.prisma.scheduledMessage.delete({ where: { id } });
  await audit(ctx, { actor, action: 'message.schedule.delete', meta: { id } });
}

/** Envoie une annonce échue. Idempotent : un envoi déjà fait, désactivé ou supprimé est ignoré. */
export async function sendScheduled(ctx: ServiceContext, id: string): Promise<void> {
  const claimed = await ctx.prisma.scheduledMessage.updateMany({
    where: { id, guildId: ctx.guildId, enabled: true, sentAt: null },
    data: { sentAt: ctx.now() },
  });
  if (claimed.count === 0) return;
  const row = await ctx.prisma.scheduledMessage.findUniqueOrThrow({ where: { id } });
  try {
    const sent = await ctx.gateway.sendMessage(row.channelId, buildPayload(row));
    await ctx.prisma.scheduledMessage.update({ where: { id }, data: { sentMessageId: sent.id } });
    await audit(ctx, { actor: { source: 'system', discordUserId: 'system' }, action: 'message.scheduled.sent', targetId: row.channelId, meta: { id } });
  } catch (error) {
    // L'envoi a échoué : on rend l'annonce rejouable par la tâche (nouvelle tentative avec délai).
    await ctx.prisma.scheduledMessage.update({ where: { id }, data: { sentAt: null } });
    throw error;
  }
}

export function registerMessageJobs(registry: JobRegistry): void {
  registry.register('message.send', (ctx, payload) => sendScheduled(ctx, (payload as { id: string }).id));
}

// ---------- bienvenue / départ ----------

async function sendAuto(ctx: ServiceContext, kind: 'welcome' | 'leave', member: { id: string; username: string }): Promise<void> {
  const cfg = await loadModuleConfig(ctx, 'messages');
  const conf = cfg[kind];
  if (!cfg.enabled || !conf.enabled || !conf.channelId || !conf.message.trim()) return;
  const guild = await ctx.gateway.getGuild();
  const body = renderVariables(conf.message, { userId: member.id, username: member.username, server: guild.name, memberCount: guild.memberCount });
  await ctx.gateway.sendMessage(conf.channelId, {
    ...(conf.asEmbed ? { embeds: [{ description: body, color: 0xc8102e }] } : { content: body }),
    // Seul le nouvel arrivant peut être notifié par la mention {user}.
    allowMentions: { users: kind === 'welcome' ? [member.id] : [] },
  });
}

export const sendWelcome = (ctx: ServiceContext, member: Pick<GatewayMember, 'id' | 'username'>) => sendAuto(ctx, 'welcome', member);
export const sendLeave = (ctx: ServiceContext, member: Pick<GatewayMember, 'id' | 'username'>) => sendAuto(ctx, 'leave', member);
