import type { Prisma, Ticket, TicketCategory } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';
import { loadModuleConfig } from './config';
import type { Page } from './sanctions';

const MAX_NAME = 60;
const MAX_CONTENT = 4000;

// ---------- utilitaires ----------

export const ticketButtonId = {
  open: (categoryId: string) => `ticket:open:${categoryId}`,
  close: (ticketId: string) => `ticket:close:${ticketId}`,
  rate: (ticketId: string, score: number) => `ticket:rate:${ticketId}:${score}`,
};

async function emitUpdate(ctx: ServiceContext, ticketId: string, status: string): Promise<void> {
  await ctx.bus.emit({ type: 'ticket.updated', guildId: ctx.guildId, at: ctx.now(), data: { ticketId, status } });
}

async function assertEnabled(ctx: ServiceContext): Promise<void> {
  if (!(await loadModuleConfig(ctx, 'tickets')).enabled) throw new ValidationError('Le module de tickets est désactivé.');
}

async function nextTicketNumber(ctx: ServiceContext): Promise<number> {
  const row = await ctx.prisma.guildConfig.upsert({
    where: { guildId: ctx.guildId },
    create: { guildId: ctx.guildId, ticketCounter: 1 },
    update: { ticketCounter: { increment: 1 } },
    select: { ticketCounter: true },
  });
  return row.ticketCounter;
}

/** Verrou par membre : deux ouvertures simultanées (double clic) ne créent qu'un ticket. */
const openLocks = new Map<string, Promise<unknown>>();
async function withUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const previous = openLocks.get(userId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(fn);
  openLocks.set(userId, run);
  try {
    return await run;
  } finally {
    if (openLocks.get(userId) === run) openLocks.delete(userId);
  }
}

async function getTicketOrThrow(ctx: ServiceContext, id: string) {
  const ticket = await ctx.prisma.ticket.findFirst({ where: { id, guildId: ctx.guildId }, include: { category: true } });
  if (!ticket) throw new NotFoundError('Ticket introuvable.');
  return ticket;
}

/** Staff de la catégorie : détient ticket.manage et, si la catégorie définit des rôles, l'un d'eux sur Discord. */
async function assertCategoryStaff(ctx: ServiceContext, actor: Actor, category: TicketCategory): Promise<void> {
  await requirePermission(ctx, actor, 'ticket.manage');
  if (category.staffRoleIds.length === 0 || actor.source === 'system') return;
  const member = await ctx.gateway.getMember(actor.discordUserId);
  const ok = member?.isOwner || member?.roleIds.some((r) => category.staffRoleIds.includes(r));
  if (!ok) throw new ForbiddenError('Seul le staff de cette catégorie peut effectuer cette action.');
}

/** Lecture : si la catégorie définit des rôles staff, seuls ces rôles (ou les gestionnaires d'accès) voient le contenu. */
async function assertCategoryReader(ctx: ServiceContext, actor: Actor, category: TicketCategory): Promise<void> {
  await requirePermission(ctx, actor, 'ticket.read');
  if (category.staffRoleIds.length === 0 || actor.source === 'system') return;
  if ((await ctx.grantsFor(actor)).has('access.manage')) return;
  const member = await ctx.gateway.getMember(actor.discordUserId);
  if (!(member?.isOwner || member?.roleIds.some((r) => category.staffRoleIds.includes(r)))) {
    throw new ForbiddenError('Ce ticket est réservé au staff de sa catégorie.');
  }
}

// ---------- catégories ----------

export interface CategoryInput {
  name: string;
  description?: string | undefined;
  staffRoleIds?: string[] | undefined;
  parentChannelId?: string | null | undefined;
  maxOpenPerUser?: number | undefined;
  welcomeMessage?: string | null | undefined;
  enabled?: boolean | undefined;
}

function validateCategory(input: Partial<CategoryInput>): void {
  if (input.name !== undefined && (input.name.trim().length < 1 || input.name.length > MAX_NAME)) throw new ValidationError(`Nom de catégorie invalide (1 à ${MAX_NAME} caractères).`);
  if (input.maxOpenPerUser !== undefined && (!Number.isInteger(input.maxOpenPerUser) || input.maxOpenPerUser < 1 || input.maxOpenPerUser > 10)) throw new ValidationError('Le nombre de tickets ouverts par membre doit être compris entre 1 et 10.');
  if (input.welcomeMessage && input.welcomeMessage.length > 1500) throw new ValidationError('Message d’accueil trop long (1500 caractères).');
}

export async function listCategories(ctx: ServiceContext, actor: Actor): Promise<TicketCategory[]> {
  await requirePermission(ctx, actor, 'ticket.read');
  return ctx.prisma.ticketCategory.findMany({ where: { guildId: ctx.guildId }, orderBy: { createdAt: 'asc' } });
}

export async function createCategory(ctx: ServiceContext, actor: Actor, input: CategoryInput): Promise<TicketCategory> {
  await requirePermission(ctx, actor, 'ticket.manage');
  validateCategory(input);
  if (input.staffRoleIds?.length) {
    const known = new Set((await ctx.gateway.listRoles()).map((r) => r.id));
    const missing = input.staffRoleIds.filter((r) => !known.has(r));
    if (missing.length) throw new ValidationError(`Rôle introuvable sur Discord : ${missing.join(', ')}.`);
  }
  const created = await ctx.prisma.ticketCategory.create({
    data: {
      guildId: ctx.guildId, name: input.name.trim(), description: input.description ?? null, staffRoleIds: input.staffRoleIds ?? [],
      parentChannelId: input.parentChannelId ?? null, maxOpenPerUser: input.maxOpenPerUser ?? 1, welcomeMessage: input.welcomeMessage ?? null, enabled: input.enabled ?? true,
    },
  });
  await audit(ctx, { actor, action: 'ticket.category.create', after: { id: created.id, name: created.name } });
  return created;
}

export async function updateCategory(ctx: ServiceContext, actor: Actor, id: string, patch: Partial<CategoryInput>): Promise<TicketCategory> {
  await requirePermission(ctx, actor, 'ticket.manage');
  validateCategory(patch);
  const before = await ctx.prisma.ticketCategory.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!before) throw new NotFoundError('Catégorie introuvable.');
  const data: Prisma.TicketCategoryUpdateInput = {};
  if (patch.name !== undefined) data.name = patch.name.trim();
  if (patch.description !== undefined) data.description = patch.description;
  if (patch.staffRoleIds !== undefined) data.staffRoleIds = patch.staffRoleIds;
  if (patch.parentChannelId !== undefined) data.parentChannelId = patch.parentChannelId;
  if (patch.maxOpenPerUser !== undefined) data.maxOpenPerUser = patch.maxOpenPerUser;
  if (patch.welcomeMessage !== undefined) data.welcomeMessage = patch.welcomeMessage;
  if (patch.enabled !== undefined) data.enabled = patch.enabled;
  const after = await ctx.prisma.ticketCategory.update({ where: { id }, data });
  await audit(ctx, { actor, action: 'ticket.category.update', before, after, meta: { id } });
  return after;
}

export async function deleteCategory(ctx: ServiceContext, actor: Actor, id: string): Promise<void> {
  await requirePermission(ctx, actor, 'ticket.manage');
  const used = await ctx.prisma.ticket.count({ where: { categoryId: id, guildId: ctx.guildId } });
  if (used > 0) throw new ValidationError('Cette catégorie contient des tickets : désactivez-la plutôt que de la supprimer.');
  const res = await ctx.prisma.ticketCategory.deleteMany({ where: { id, guildId: ctx.guildId } });
  if (res.count === 0) throw new NotFoundError('Catégorie introuvable.');
  await audit(ctx, { actor, action: 'ticket.category.delete', meta: { id } });
}

// ---------- panneau ----------

export async function publishPanel(ctx: ServiceContext, actor: Actor, channelId: string): Promise<{ messageId: string }> {
  await requirePermission(ctx, actor, 'ticket.manage', { targetId: channelId });
  await assertEnabled(ctx);
  const categories = (await ctx.prisma.ticketCategory.findMany({ where: { guildId: ctx.guildId, enabled: true }, orderBy: { createdAt: 'asc' } })).slice(0, 5);
  if (categories.length === 0) throw new ValidationError('Créez au moins une catégorie de tickets avant de publier le panneau.');
  const sent = await ctx.gateway.sendMessage(channelId, {
    embeds: [{ title: 'Support', description: 'Choisissez une catégorie pour ouvrir un ticket. Un salon privé sera créé pour vous et l’équipe.', color: 0xc8102e }],
    components: [{ type: 1, components: categories.map((c) => ({ type: 2, style: 2, label: c.name.slice(0, 80), custom_id: ticketButtonId.open(c.id) })) }],
  });
  await audit(ctx, { actor, action: 'ticket.panel.publish', targetId: channelId, meta: { messageId: sent.id } });
  return { messageId: sent.id };
}

// ---------- cycle de vie ----------

export interface OpenResult {
  ticket: Ticket;
  channelId: string;
}

/** Ouvre un ticket pour un membre (action initiée par le membre lui-même, sans permission de staff). */
export function openTicket(ctx: ServiceContext, userId: string, categoryId: string, subject?: string): Promise<OpenResult> {
  return withUserLock(userId, () => openTicketUnlocked(ctx, userId, categoryId, subject));
}

async function openTicketUnlocked(ctx: ServiceContext, userId: string, categoryId: string, subject?: string): Promise<OpenResult> {
  await assertEnabled(ctx);
  const cfg = await loadModuleConfig(ctx, 'tickets');
  const category = await ctx.prisma.ticketCategory.findFirst({ where: { id: categoryId, guildId: ctx.guildId } });
  if (!category || !category.enabled) throw new NotFoundError('Cette catégorie de tickets n’est pas disponible.');
  const member = await ctx.gateway.getMember(userId);
  if (!member) throw new NotFoundError('Membre introuvable sur le serveur.');
  if (subject && subject.length > 200) throw new ValidationError('Le sujet est trop long (200 caractères).');

  const open = await ctx.prisma.ticket.findMany({ where: { guildId: ctx.guildId, openerId: userId, status: 'open' } });
  const sameCategory = open.filter((t) => t.categoryId === categoryId);
  if (sameCategory.length >= category.maxOpenPerUser) {
    const existing = sameCategory[0]!;
    throw new ValidationError(`Vous avez déjà un ticket ouvert dans cette catégorie : ${existing.channelId ? `<#${existing.channelId}>` : `n°${existing.number}`}.`);
  }
  if (open.length >= cfg.maxOpenTotalPerUser) throw new ValidationError(`Limite de ${cfg.maxOpenTotalPerUser} tickets ouverts atteinte.`);

  const number = await nextTicketNumber(ctx);
  const name = `ticket-${String(number).padStart(4, '0')}-${member.username.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'membre'}`;
  const channel = await ctx.gateway.createPrivateChannel(
    { name, parentId: category.parentChannelId ?? undefined, topic: `Ticket n°${number} — ${category.name}`, userIds: [userId], roleIds: category.staffRoleIds },
    `Ticket n°${number}`,
  );
  let ticket: Ticket;
  try {
    ticket = await ctx.prisma.ticket.create({
      data: { guildId: ctx.guildId, number, categoryId, channelId: channel.id, openerId: userId, subject: subject ?? null, createdAt: ctx.now() },
    });
  } catch (error) {
    await ctx.gateway.deleteChannel(channel.id, 'Création du ticket échouée').catch(() => false);
    throw error;
  }
  try {
    await ctx.gateway.sendMessage(channel.id, {
      content: `<@${userId}>`,
      allowMentions: { users: [userId] },
      embeds: [{ title: `Ticket n°${number} — ${category.name}`, description: category.welcomeMessage ?? 'Décrivez votre demande : l’équipe vous répondra ici.', color: 0xc8102e, ...(subject ? { fields: [{ name: 'Sujet', value: subject }] } : {}) }],
      components: [{ type: 1, components: [{ type: 2, style: 4, label: 'Fermer le ticket', custom_id: ticketButtonId.close(ticket.id) }] }],
    });
  } catch (error) {
    ctx.logger.warn({ err: error, ticketId: ticket.id }, 'message d’accueil du ticket non envoyé');
  }
  await audit(ctx, { actor: { source: 'discord', discordUserId: userId }, action: 'ticket.open', targetId: ticket.id, after: { number, categoryId } });
  await emitUpdate(ctx, ticket.id, 'open');
  return { ticket, channelId: channel.id };
}

export async function assign(ctx: ServiceContext, actor: Actor, ticketId: string, assigneeId: string | null): Promise<Ticket> {
  const ticket = await getTicketOrThrow(ctx, ticketId);
  await assertCategoryStaff(ctx, actor, ticket.category);
  if (ticket.status !== 'open') throw new ValidationError('Ce ticket est fermé.');
  if (assigneeId && !(await ctx.gateway.getMember(assigneeId))) throw new NotFoundError('Membre introuvable sur le serveur.');
  const updated = await ctx.prisma.ticket.update({ where: { id: ticketId }, data: { assigneeId } });
  await audit(ctx, { actor, action: 'ticket.assign', targetId: ticketId, before: { assigneeId: ticket.assigneeId }, after: { assigneeId } });
  await emitUpdate(ctx, ticketId, 'open');
  return updated;
}

export async function addParticipant(ctx: ServiceContext, actor: Actor, ticketId: string, userId: string): Promise<void> {
  const ticket = await getTicketOrThrow(ctx, ticketId);
  await assertCategoryStaff(ctx, actor, ticket.category);
  if (ticket.status !== 'open' || !ticket.channelId) throw new ValidationError('Ce ticket est fermé.');
  if (!(await ctx.gateway.getMember(userId))) throw new NotFoundError('Membre introuvable sur le serveur.');
  await ctx.gateway.setChannelAccess(ticket.channelId, userId, true, `Ajouté au ticket n°${ticket.number}`);
  await ctx.prisma.ticketParticipant.upsert({
    where: { ticketId_userId: { ticketId, userId } },
    create: { ticketId, userId, addedBy: actor.discordUserId, addedAt: ctx.now() },
    update: {},
  });
  await audit(ctx, { actor, action: 'ticket.participant.add', targetId: ticketId, meta: { userId } });
}

export async function removeParticipant(ctx: ServiceContext, actor: Actor, ticketId: string, userId: string): Promise<void> {
  const ticket = await getTicketOrThrow(ctx, ticketId);
  await assertCategoryStaff(ctx, actor, ticket.category);
  if (userId === ticket.openerId) throw new ValidationError('L’auteur du ticket ne peut pas être retiré : fermez le ticket.');
  if (ticket.status !== 'open' || !ticket.channelId) throw new ValidationError('Ce ticket est fermé.');
  await ctx.gateway.setChannelAccess(ticket.channelId, userId, false, `Retiré du ticket n°${ticket.number}`);
  await ctx.prisma.ticketParticipant.deleteMany({ where: { ticketId, userId } });
  await audit(ctx, { actor, action: 'ticket.participant.remove', targetId: ticketId, meta: { userId } });
}

// ---------- messages et transcription ----------

/** Conserve les messages d'un salon de ticket ouvert (pour la transcription). */
export async function recordTicketMessage(
  ctx: ServiceContext,
  msg: { channelId: string; messageId: string; authorId: string; authorName: string; content: string; isBot?: boolean },
): Promise<void> {
  if (!msg.content.trim()) return;
  const ticket = await ctx.prisma.ticket.findFirst({ where: { guildId: ctx.guildId, channelId: msg.channelId, status: 'open' }, select: { id: true } });
  if (!ticket) return;
  await ctx.prisma.ticketMessage.upsert({
    where: { discordMessageId: msg.messageId },
    create: { ticketId: ticket.id, discordMessageId: msg.messageId, authorId: msg.authorId, authorName: msg.authorName.slice(0, 80), content: msg.content.slice(0, MAX_CONTENT), createdAt: ctx.now() },
    update: {},
  });
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

/** Transcription HTML autonome : tout contenu utilisateur est échappé. */
export async function buildTranscript(ctx: ServiceContext, ticketId: string): Promise<string> {
  const ticket = await getTicketOrThrow(ctx, ticketId);
  const messages = await ctx.prisma.ticketMessage.findMany({ where: { ticketId }, orderBy: { createdAt: 'asc' } });
  const rows = messages
    .map((m) => `<div class="m"><span class="a">${escapeHtml(m.authorName)}</span> <span class="t">${m.createdAt.toISOString()}</span><p>${escapeHtml(m.content).replace(/\n/g, '<br>')}</p></div>`)
    .join('\n');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Ticket n°${ticket.number}</title><style>body{font:14px system-ui;background:#0a0b0d;color:#e7e8ea;max-width:760px;margin:2rem auto}.m{border-bottom:1px solid #24262c;padding:.5rem 0}.a{font-weight:600}.t{color:#8a8e98;font-size:12px}p{margin:.25rem 0}</style></head><body><h1>Ticket n°${ticket.number} — ${escapeHtml(ticket.category.name)}</h1><p>Ouvert par ${escapeHtml(ticket.openerId)}</p>${rows || '<p>Aucun message.</p>'}</body></html>`;
}

// ---------- fermeture ----------

export async function close(ctx: ServiceContext, actor: Actor, ticketId: string, reason?: string): Promise<Ticket> {
  const ticket = await getTicketOrThrow(ctx, ticketId);
  if (ticket.status !== 'open') throw new ValidationError('Ce ticket est déjà fermé.');
  if (actor.discordUserId !== ticket.openerId) await assertCategoryStaff(ctx, actor, ticket.category);
  const cleanReason = reason?.trim().slice(0, 300) || undefined;

  // La transcription est enregistrée AVANT la suppression du salon.
  const claim = await ctx.prisma.ticket.updateMany({ where: { id: ticketId, status: 'open' }, data: { status: 'closing' } });
  if (claim.count === 0) throw new ValidationError('Ce ticket est déjà fermé.');
  let updated: Ticket;
  try {
    const html = await buildTranscript(ctx, ticketId);
    await ctx.prisma.ticketTranscript.upsert({ where: { ticketId }, create: { ticketId, html, createdAt: ctx.now() }, update: { html } });
    updated = await ctx.prisma.ticket.update({
      where: { id: ticketId },
      data: { status: 'closed', closedAt: ctx.now(), closedBy: actor.discordUserId, closeReason: cleanReason ?? null, channelId: null },
    });
  } catch (error) {
    await ctx.prisma.ticket.updateMany({ where: { id: ticketId, status: 'closing' }, data: { status: 'open' } });
    throw error;
  }
  if (ticket.channelId) {
    try {
      await ctx.gateway.deleteChannel(ticket.channelId, `Ticket n°${ticket.number} fermé`);
    } catch (error) {
      ctx.logger.warn({ err: error, ticketId }, 'salon du ticket non supprimé');
    }
  }
  const cfg = await loadModuleConfig(ctx, 'tickets');
  if (cfg.logChannelId) {
    await ctx.gateway
      .sendMessage(cfg.logChannelId, { embeds: [{ title: `Ticket n°${ticket.number} fermé`, description: `Par <@${actor.discordUserId}>${cleanReason ? ` — ${cleanReason}` : ''}`, color: 0x2b2d31 }] })
      .catch((error: unknown) => ctx.logger.warn({ err: error }, 'annonce de fermeture non envoyée'));
  }
  // Invitation à noter le service, par message privé individuel.
  await ctx.gateway
    .sendDm(ticket.openerId, {
      embeds: [{ title: `Votre ticket n°${ticket.number} est fermé`, description: 'Comment s’est passé votre échange ? (1 = décevant, 5 = excellent)', color: 0xc8102e }],
      components: [{ type: 1, components: [1, 2, 3, 4, 5].map((n) => ({ type: 2, style: 2, label: String(n), custom_id: ticketButtonId.rate(ticketId, n) })) }],
    })
    .catch(() => false);
  await audit(ctx, { actor, action: 'ticket.close', targetId: ticketId, meta: { reason: cleanReason } });
  await emitUpdate(ctx, ticketId, 'closed');
  return updated;
}

export async function reopen(ctx: ServiceContext, actor: Actor, ticketId: string): Promise<OpenResult> {
  const ticket = await getTicketOrThrow(ctx, ticketId);
  await assertCategoryStaff(ctx, actor, ticket.category);
  if (ticket.status !== 'closed') throw new ValidationError('Ce ticket n’est pas fermé.');
  const member = await ctx.gateway.getMember(ticket.openerId);
  if (!member) throw new ValidationError('L’auteur du ticket a quitté le serveur.');
  const clash = await ctx.prisma.ticket.count({ where: { guildId: ctx.guildId, openerId: ticket.openerId, categoryId: ticket.categoryId, status: 'open' } });
  if (clash >= ticket.category.maxOpenPerUser) throw new ValidationError('L’auteur a déjà un ticket ouvert dans cette catégorie.');
  const participants = await ctx.prisma.ticketParticipant.findMany({ where: { ticketId } });
  const channel = await ctx.gateway.createPrivateChannel(
    { name: `ticket-${String(ticket.number).padStart(4, '0')}`, parentId: ticket.category.parentChannelId ?? undefined, userIds: [ticket.openerId, ...participants.map((p) => p.userId)], roleIds: ticket.category.staffRoleIds },
    `Réouverture du ticket n°${ticket.number}`,
  );
  await ctx.gateway
    .sendMessage(channel.id, {
      content: `<@${ticket.openerId}>`,
      allowMentions: { users: [ticket.openerId] },
      embeds: [{ title: `Ticket n°${ticket.number} rouvert`, description: 'Ce ticket a été rouvert par le staff.', color: 0xc8102e }],
      components: [{ type: 1, components: [{ type: 2, style: 4, label: 'Fermer le ticket', custom_id: ticketButtonId.close(ticketId) }] }],
    })
    .catch(() => undefined);
  const updated = await ctx.prisma.ticket.update({ where: { id: ticketId }, data: { status: 'open', channelId: channel.id, closedAt: null, closedBy: null, closeReason: null } });
  await audit(ctx, { actor, action: 'ticket.reopen', targetId: ticketId });
  await emitUpdate(ctx, ticketId, 'open');
  return { ticket: updated, channelId: channel.id };
}

export async function rate(ctx: ServiceContext, ticketId: string, userId: string, score: number, comment?: string) {
  if (!Number.isInteger(score) || score < 1 || score > 5) throw new ValidationError('La note doit être un entier de 1 à 5.');
  const ticket = await getTicketOrThrow(ctx, ticketId);
  if (ticket.openerId !== userId) throw new ForbiddenError('Seul l’auteur du ticket peut le noter.');
  if (ticket.status !== 'closed') throw new ValidationError('Le ticket doit être fermé pour être noté.');
  const existing = await ctx.prisma.ticketRating.findUnique({ where: { ticketId } });
  if (existing) throw new ValidationError('Ce ticket a déjà été noté.');
  const created = await ctx.prisma.ticketRating.create({ data: { ticketId, score, comment: comment?.slice(0, 500) ?? null, createdAt: ctx.now() } });
  await audit(ctx, { actor: { source: 'discord', discordUserId: userId }, action: 'ticket.rate', targetId: ticketId, meta: { score } });
  return created;
}

// ---------- consultation ----------

export interface TicketFilter {
  status?: 'open' | 'closed' | undefined;
  categoryId?: string | undefined;
  openerId?: string | undefined;
  assigneeId?: string | undefined;
}

/** La liste (métadonnées) est visible avec member.view ; le sujet n'est masqué qu'aux détenteurs sans ticket.read. */
export async function listTickets(ctx: ServiceContext, actor: Actor, filter: TicketFilter, paging: { page: number; pageSize: number }): Promise<Page<Omit<Ticket, 'subject'> & { subject: string | null; categoryName: string; rating: number | null }>> {
  await requirePermission(ctx, actor, 'member.view');
  const canRead = (await ctx.grantsFor(actor)).has('ticket.read');
  const pageSize = Math.min(Math.max(paging.pageSize, 1), 100);
  const page = Math.max(paging.page, 0);
  const where: Prisma.TicketWhereInput = { guildId: ctx.guildId };
  if (filter.status) where.status = filter.status;
  if (filter.categoryId) where.categoryId = filter.categoryId;
  if (filter.openerId) where.openerId = filter.openerId;
  if (filter.assigneeId) where.assigneeId = filter.assigneeId;
  const [rows, total] = await Promise.all([
    ctx.prisma.ticket.findMany({ where, orderBy: { number: 'desc' }, skip: page * pageSize, take: pageSize, include: { category: { select: { name: true } }, rating: { select: { score: true } } } }),
    ctx.prisma.ticket.count({ where }),
  ]);
  const items = rows.map(({ category, rating, ...t }) => ({ ...t, subject: canRead ? t.subject : null, categoryName: category.name, rating: rating?.score ?? null }));
  return { items, total, page, pageSize };
}

export async function getTicket(ctx: ServiceContext, actor: Actor, ticketId: string) {
  await requirePermission(ctx, actor, 'ticket.read');
  const ticket = await ctx.prisma.ticket.findFirst({
    where: { id: ticketId, guildId: ctx.guildId },
    include: { category: true, participants: true, rating: true, messages: { orderBy: { createdAt: 'asc' }, take: 500 } },
  });
  if (!ticket) throw new NotFoundError('Ticket introuvable.');
  await assertCategoryReader(ctx, actor, ticket.category);
  return ticket;
}

export async function getTranscriptHtml(ctx: ServiceContext, actor: Actor, ticketId: string): Promise<string> {
  await requirePermission(ctx, actor, 'ticket.read');
  const t = await ctx.prisma.ticketTranscript.findFirst({ where: { ticketId, ticket: { guildId: ctx.guildId } }, include: { ticket: { include: { category: true } } } });
  if (!t) throw new NotFoundError('Aucune transcription pour ce ticket.');
  await assertCategoryReader(ctx, actor, t.ticket.category);
  await audit(ctx, { actor, action: 'ticket.transcript.read', targetId: ticketId });
  return t.html;
}
