import { TIMELINE_CATEGORIES, type TimelineCategory, type TimelineItem } from '@arasaka/shared';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ValidationError } from '../errors';
import { requirePermission } from './audit';
import { visibleAuditWhere } from './auditScope';

export interface TimelineQuery {
  categories?: TimelineCategory[] | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  search?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

const VOICE_TITLES: Record<string, string> = {
  join: 'A rejoint un salon vocal', leave: 'A quitté le vocal', move: 'A changé de salon vocal',
  mute: 'S’est rendu muet', unmute: 'N’est plus muet', deaf: 'S’est mis en sourdine', undeaf: 'N’est plus en sourdine',
};
const MEMBER_TITLES: Record<string, string> = { 'member.join': 'A rejoint le serveur', 'member.leave': 'A quitté le serveur', 'member.rejoin': 'Est revenu sur le serveur' };
const MESSAGE_TITLES: Record<string, string> = { create: 'Message envoyé', edit: 'Message modifié', delete: 'Message supprimé' };

interface Cursor { at: Date; id: string }
const encode = (c: Cursor) => Buffer.from(`${c.at.toISOString()}|${c.id}`).toString('base64url');
function decode(raw: string): Cursor {
  const [iso, ...rest] = Buffer.from(raw, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || rest.length === 0) throw new ValidationError('Curseur de pagination invalide.');
  return { at, id: rest.join('|') };
}

type Loader = (take: number, range: { lt?: Date; eq?: Date; gte?: Date; lte?: Date }) => Promise<TimelineItem[]>;

/** Fusionne les sources d'un membre en un fil unique trié `at desc, id desc`, paginé par curseur. */
export async function getTimeline(ctx: ServiceContext, actor: Actor, userId: string, q: TimelineQuery = {}): Promise<{ items: TimelineItem[]; nextCursor: string | null }> {
  await requirePermission(ctx, actor, 'activity.read', { targetId: userId });
  const grants = await ctx.grantsFor(actor);
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
  const wanted = new Set(q.categories?.length ? q.categories : TIMELINE_CATEGORIES);
  const g = ctx.guildId;
  const at = (r: { lt?: Date; eq?: Date; gte?: Date; lte?: Date }) => {
    const w: { lt?: Date; gte?: Date; lte?: Date; equals?: Date } = {};
    if (r.lt) w.lt = r.lt;
    if (r.eq) w.equals = r.eq;
    const lo = q.from && (!r.gte || q.from > r.gte) ? q.from : r.gte;
    if (lo) w.gte = lo;
    const hi = q.to && (!r.lte || q.to < r.lte) ? q.to : r.lte;
    if (hi) w.lte = hi;
    return w;
  };
  const order = <K extends string>(field: K) => [{ [field]: 'desc' }, { id: 'desc' }] as never;
  const p = ctx.prisma;

  const loaders: [TimelineCategory, boolean, Loader][] = [
    ['member', true, async (take, r) => (await p.activityEvent.findMany({ where: { guildId: g, userId, at: at(r) }, orderBy: order('at'), take })).map((e) => ({
      id: `member:${e.id}`, at: e.at, category: 'member', type: e.type, title: MEMBER_TITLES[e.type] ?? e.type, actorId: null, origin: e.origin === 'inferred' ? 'inferred' : 'discord', data: (e.data ?? {}) as Record<string, unknown>,
    }))],
    ['message', true, async (take, r) => (await p.messageEvent.findMany({ where: { guildId: g, userId, at: at(r) }, orderBy: order('at'), take })).map((e) => ({
      id: `message:${e.id}`, at: e.at, category: 'message', type: `message.${e.kind}`, title: MESSAGE_TITLES[e.kind] ?? e.kind, actorId: null, origin: 'discord', data: { channelId: e.channelId, messageId: e.messageId, length: e.length, attachments: e.attachments },
    }))],
    ['voice', true, async (take, r) => (await p.voiceEvent.findMany({ where: { guildId: g, userId, at: at(r) }, orderBy: order('at'), take })).map((e) => ({
      id: `voice:${e.id}`, at: e.at, category: 'voice', type: `voice.${e.kind}`, title: VOICE_TITLES[e.kind] ?? e.kind, actorId: null, origin: e.origin === 'inferred' ? 'inferred' : 'discord', data: { channelId: e.channelId, fromChannelId: e.fromChannelId },
    }))],
    ['role', true, async (take, r) => (await p.roleChange.findMany({ where: { guildId: g, userId, at: at(r) }, orderBy: order('at'), take })).map((e) => ({
      id: `role:${e.id}`, at: e.at, category: 'role', type: `role.${e.kind}`, title: e.kind === 'add' ? 'Rôle ajouté' : 'Rôle retiré', actorId: e.actorId, origin: e.actorId ? 'staff' : 'discord', data: { roleId: e.roleId },
    }))],
    ['nickname', true, async (take, r) => (await p.nicknameChange.findMany({ where: { guildId: g, userId, at: at(r) }, orderBy: order('at'), take })).map((e) => ({
      id: `nickname:${e.id}`, at: e.at, category: 'nickname', type: 'nickname.change', title: 'Pseudonyme modifié', actorId: e.actorId, origin: e.actorId ? 'staff' : 'discord', data: { oldNick: e.oldNick, newNick: e.newNick },
    }))],
    ['sanction', grants.has('sanction.view'), async (take, r) => (await p.sanction.findMany({ where: { guildId: g, targetId: userId, createdAt: at(r) }, orderBy: order('createdAt'), take })).map((e) => ({
      id: `sanction:${e.id}`, at: e.createdAt, category: 'sanction', type: `sanction.${e.type.toLowerCase()}`, title: `Sanction : ${e.type}`, actorId: e.moderatorId, origin: e.source === 'automod' || e.source === 'system' ? 'system' : 'staff', caseNumber: e.caseNumber, data: { reason: e.reason, status: e.status, caseId: e.caseId },
    }))],
    ['note', grants.has('member.note'), async (take, r) => (await p.staffNote.findMany({ where: { guildId: g, targetId: userId, createdAt: at(r) }, orderBy: order('createdAt'), take })).map((e) => ({
      id: `note:${e.id}`, at: e.createdAt, category: 'note', type: 'note.add', title: 'Note du staff ajoutée', actorId: e.authorId, origin: 'staff', data: { noteId: e.id },
    }))],
    ['staff', grants.has('audit.read'), async (take, r) => (await p.auditLog.findMany({ where: { guildId: g, targetId: userId, createdAt: at(r), ...visibleAuditWhere(grants, actor) }, orderBy: order('createdAt'), take })).map((e) => ({
      id: `staff:${e.id}`, at: e.createdAt, category: 'staff', type: e.action, title: `Action du staff : ${e.action}`, actorId: e.actorId, origin: e.source === 'automod' || e.source === 'system' ? 'system' : 'staff', data: { reason: e.reason, outcome: e.outcome, auditId: e.id },
    }))],
    ['ticket', grants.has('ticket.read'), async (take, r) => (await p.ticket.findMany({ where: { guildId: g, openerId: userId, createdAt: at(r) }, orderBy: order('createdAt'), take })).map((e) => ({
      id: `ticket:${e.id}`, at: e.createdAt, category: 'ticket', type: 'ticket.open', title: `Ticket #${e.number} ouvert`, actorId: userId, origin: 'discord', data: { ticketId: e.id, status: e.status },
    }))],
    ['automation', grants.has('audit.read'), async (take, r) => (await p.automationEvent.findMany({ where: { guildId: g, userId, at: at(r) }, orderBy: order('at'), take })).map((e) => ({
      id: `automation:${e.id}`, at: e.at, category: 'automation', type: `automation.${e.ruleId}`, title: `Automatisation : ${e.ruleId}${e.simulated ? ' (simulation)' : ''}`, actorId: null, origin: 'system', data: { outcome: e.outcome, simulated: e.simulated },
    }))],
  ];
  const active = loaders.filter(([cat, allowed]) => allowed && wanted.has(cat)).map(([, , l]) => l);

  const term = q.search?.trim().toLowerCase();
  const matches = (i: TimelineItem) => !term || `${i.title} ${i.type} ${JSON.stringify(i.data)}`.toLowerCase().includes(term);
  const after = (i: TimelineItem, c: Cursor) => i.at < c.at || (i.at.getTime() === c.at.getTime() && i.id < c.id);

  let cursor = q.cursor ? decode(q.cursor) : undefined;
  const out: TimelineItem[] = [];
  const batch = term ? 200 : limit + 1;
  for (let round = 0; round < (term ? 25 : 1) && out.length <= limit; round++) {
    const parts = await Promise.all(
      active.map(async (load) => {
        if (!cursor) return load(batch, {});
        const [older, tied] = await Promise.all([load(batch, { lt: cursor.at }), load(1000, { eq: cursor.at })]);
        return [...tied, ...older];
      }),
    );
    let merged = parts.flat().sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    if (cursor) merged = merged.filter((i) => after(i, cursor as Cursor));
    const window = merged.slice(0, batch);
    out.push(...window.filter(matches));
    const last = window.at(-1);
    if (!last || window.length < batch) break;
    cursor = { at: last.at, id: last.id };
  }
  const items = out.slice(0, limit);
  const more = out.length > limit;
  const tail = items.at(-1);
  return { items, nextCursor: more && tail ? encode({ at: tail.at, id: tail.id }) : null };
}
