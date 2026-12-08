import { CHANNEL_PERMISSION_KEYS } from '@arasaka/shared';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { NotFoundError, ValidationError } from '../errors';
import type { ChannelCreateInput, ChannelEditInput, GatewayChannel } from '../ports/discordGateway';
import { audit, requirePermission } from './audit';
import { loadModuleConfig } from './config';

async function find(ctx: ServiceContext, channelId: string): Promise<GatewayChannel> {
  const channel = (await ctx.gateway.listChannels()).find((c) => c.id === channelId);
  if (!channel) throw new NotFoundError('Salon introuvable.');
  return channel;
}

/** Liste complète des salons, avec l'identifiant du rôle @everyone (c'est celui du serveur). */
export async function listChannelsDetailed(ctx: ServiceContext, actor: Actor) {
  await requirePermission(ctx, actor, 'channel.manage');
  const [channels, guild] = await Promise.all([ctx.gateway.listChannels(), ctx.gateway.getGuild()]);
  return { channels, everyoneRoleId: guild.id };
}

export async function createChannel(ctx: ServiceContext, actor: Actor, input: ChannelCreateInput) {
  await requirePermission(ctx, actor, 'channel.manage');
  const name = input.name.trim();
  if (!name || name.length > 100) throw new ValidationError('Nom de salon invalide (1 à 100 caractères).');
  if (input.parentId) {
    const parent = await find(ctx, input.parentId);
    if (parent.type !== 'category') throw new ValidationError('Le parent doit être une catégorie.');
  }
  const created = await ctx.gateway.createChannel({ ...input, name }, `Créé par ${actor.discordUserId}`);
  await audit(ctx, { actor, action: 'channel.create', targetId: created.id, after: { name: created.name, type: input.type, parentId: input.parentId ?? null } });
  return created;
}

export async function editChannel(ctx: ServiceContext, actor: Actor, channelId: string, input: ChannelEditInput) {
  await requirePermission(ctx, actor, 'channel.manage', { targetId: channelId });
  const before = await find(ctx, channelId);
  if (input.name !== undefined && (input.name.trim() === '' || input.name.length > 100)) throw new ValidationError('Nom de salon invalide (1 à 100 caractères).');
  if (input.parentId) {
    if (before.type === 'category') throw new ValidationError('Une catégorie ne peut pas avoir de parent.');
    const parent = await find(ctx, input.parentId);
    if (parent.type !== 'category') throw new ValidationError('Le parent doit être une catégorie.');
  }
  const after = await ctx.gateway.editChannel(channelId, { ...input, ...(input.name !== undefined ? { name: input.name.trim() } : {}) }, `Modifié par ${actor.discordUserId}`);
  await audit(ctx, {
    actor, action: 'channel.edit', targetId: channelId,
    before: { name: before.name, topic: before.topic, nsfw: before.nsfw, slowmodeSeconds: before.slowmodeSeconds, parentId: before.parentId, position: before.position },
    after: { name: after.name, topic: after.topic, nsfw: after.nsfw, slowmodeSeconds: after.slowmodeSeconds, parentId: after.parentId, position: after.position },
  });
  return after;
}

/** Salons dont le bot dépend : les supprimer casserait une fonction (tickets ouverts, journalisation, accueil, panneaux…). */
async function channelUsages(ctx: ServiceContext, channelId: string): Promise<string[]> {
  const usages: string[] = [];
  if ((await ctx.prisma.ticket.count({ where: { guildId: ctx.guildId, channelId, status: 'open' } })) > 0) usages.push('ticket ouvert');
  const [logging, messages, tickets, security, automations] = await Promise.all([
    loadModuleConfig(ctx, 'logging'), loadModuleConfig(ctx, 'messages'), loadModuleConfig(ctx, 'tickets'), loadModuleConfig(ctx, 'security'), loadModuleConfig(ctx, 'automations'),
  ]);
  if (Object.values(logging.channels).includes(channelId)) usages.push('salon de journalisation');
  if (messages.welcome.channelId === channelId || messages.leave.channelId === channelId) usages.push('messages de bienvenue/départ');
  if (tickets.panelChannelId === channelId || tickets.logChannelId === channelId) usages.push('tickets');
  if (security.alertChannelId === channelId) usages.push('alertes de sécurité');
  if (automations.alertChannelId === channelId || automations.weeklyReport?.channelId === channelId) usages.push('automatisations');
  const panels = await ctx.prisma.rolePanel.count({ where: { guildId: ctx.guildId, channelId } });
  if (panels > 0) usages.push('panneau de rôles');
  return usages;
}

export async function deleteChannel(ctx: ServiceContext, actor: Actor, channelId: string) {
  await requirePermission(ctx, actor, 'channel.manage', { targetId: channelId });
  const channel = await find(ctx, channelId);
  const children = (await ctx.gateway.listChannels()).filter((c) => c.parentId === channelId).length;
  if (channel.type === 'category' && children > 0) throw new ValidationError(`Cette catégorie contient encore ${children} salon(s) : déplacez-les ou supprimez-les d’abord.`);
  const usages = await channelUsages(ctx, channelId);
  if (usages.length > 0) throw new ValidationError(`Ce salon est utilisé par le bot (${usages.join(' ; ')}). Changez ces réglages avant de le supprimer.`);
  await ctx.gateway.deleteChannel(channelId, `Supprimé par ${actor.discordUserId}`);
  await audit(ctx, { actor, action: 'channel.delete', targetId: channelId, before: { name: channel.name, type: channel.type, parentId: channel.parentId } });
}

export async function getChannelPermissions(ctx: ServiceContext, actor: Actor, channelId: string) {
  await requirePermission(ctx, actor, 'channel.manage', { targetId: channelId });
  await find(ctx, channelId);
  const overwrites = await ctx.gateway.getChannelOverwrites(channelId);
  // Seules les permissions gérées ici sont renvoyées ; les surcharges de membres restent visibles mais en lecture seule côté interface.
  return overwrites.map((o) => ({ ...o, allow: o.allow.filter((p) => CHANNEL_PERMISSION_KEYS.includes(p)), deny: o.deny.filter((p) => CHANNEL_PERMISSION_KEYS.includes(p)) }));
}

export async function setChannelPermissions(ctx: ServiceContext, actor: Actor, channelId: string, targetId: string, input: { allow: string[]; deny: string[] }) {
  await requirePermission(ctx, actor, 'channel.manage', { targetId: channelId });
  await find(ctx, channelId);
  const unknown = [...input.allow, ...input.deny].filter((p) => !CHANNEL_PERMISSION_KEYS.includes(p));
  if (unknown.length > 0) throw new ValidationError(`Permission non modifiable ici : ${unknown.join(', ')}.`);
  const both = input.allow.filter((p) => input.deny.includes(p));
  if (both.length > 0) throw new ValidationError(`Une permission ne peut pas être à la fois autorisée et refusée : ${both.join(', ')}.`);
  // On conserve les permissions hors périmètre déjà présentes sur cette surcharge (ex. gérées depuis Discord).
  const current = (await ctx.gateway.getChannelOverwrites(channelId)).find((o) => o.id === targetId);
  const keep = (list: string[] | undefined) => (list ?? []).filter((p) => !CHANNEL_PERMISSION_KEYS.includes(p));
  const next = { allow: [...keep(current?.allow), ...input.allow], deny: [...keep(current?.deny), ...input.deny] };
  await ctx.gateway.setChannelOverwrite(channelId, targetId, next, `Modifié par ${actor.discordUserId}`);
  await audit(ctx, { actor, action: 'channel.permissions', targetId: channelId, meta: { target: targetId }, before: { allow: current?.allow ?? [], deny: current?.deny ?? [] }, after: next });
}

export async function resetChannelPermissions(ctx: ServiceContext, actor: Actor, channelId: string, targetId: string) {
  await requirePermission(ctx, actor, 'channel.manage', { targetId: channelId });
  await find(ctx, channelId);
  await ctx.gateway.removeChannelOverwrite(channelId, targetId, `Réinitialisé par ${actor.discordUserId}`);
  await audit(ctx, { actor, action: 'channel.permissions.reset', targetId: channelId, meta: { target: targetId } });
}
