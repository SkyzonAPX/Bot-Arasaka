import type { ActivityIngestor } from '../activity/ingestor';
import type { ServiceContext } from '../context';

/*
 * Enregistrement de l'activité. Aucune fonction ne lit ni ne stocke le contenu d'un message :
 * seuls la longueur et le nombre de pièces jointes sont conservés. Toutes sont non bloquantes
 * et n'élèvent jamais d'erreur vers l'appelant (les événements Discord ne doivent pas être ralentis).
 */

interface State {
  hourly: Map<string, { guildId: string; userId: string; channelId: string; hour: Date; count: number }>;
  counts: Map<string, { userId: string; count: number; last: Date }>;
  chain: Promise<void>;
  hooked: boolean;
}
const states = new WeakMap<ActivityIngestor, State>();

function stateOf(ing: ActivityIngestor, ctx: ServiceContext): State {
  let st = states.get(ing);
  if (!st) {
    st = { hourly: new Map(), counts: new Map(), chain: Promise.resolve(), hooked: false };
    states.set(ing, st);
  }
  if (!st.hooked) {
    st.hooked = true;
    const s = st;
    ing.onFlush(async () => {
      await s.chain;
      await writeCounters(ctx, s);
    });
  }
  return st;
}

async function writeCounters(ctx: ServiceContext, st: State): Promise<void> {
  const hourly = [...st.hourly.values()];
  const counts = [...st.counts.values()];
  st.hourly.clear();
  st.counts.clear();
  try {
    for (const h of hourly) {
      await ctx.prisma.$executeRaw`
        INSERT INTO "MessageHourly" ("guildId","userId","channelId","hour","count")
        VALUES (${h.guildId}, ${h.userId}, ${h.channelId}, ${h.hour}, ${h.count})
        ON CONFLICT ("guildId","userId","channelId","hour") DO UPDATE SET "count" = "MessageHourly"."count" + EXCLUDED."count"`;
    }
    for (const c of counts) {
      await ctx.prisma.memberProfile.updateMany({
        where: { guildId: ctx.guildId, userId: c.userId },
        data: { messageCount: { increment: c.count }, lastActivityAt: c.last },
      });
    }
  } catch (e) {
    ctx.logger.warn({ err: e }, 'activité : écriture des compteurs en échec');
  }
}

const hourOf = (d: Date) => new Date(Math.floor(d.getTime() / 3_600_000) * 3_600_000);

function safe(ctx: ServiceContext, label: string, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    ctx.logger.warn({ err: e }, `activité : ${label} ignoré`);
  }
}

export function recordMessage(
  ing: ActivityIngestor,
  ctx: ServiceContext,
  m: { messageId: string; channelId: string; userId: string; kind: 'create' | 'edit' | 'delete'; length: number; attachments: number; isBot: boolean },
): void {
  if (m.isBot) return;
  safe(ctx, 'message', () => {
    const at = ctx.now();
    ing.enqueue({
      table: 'messageEvent',
      data: { guildId: ctx.guildId, userId: m.userId, channelId: m.channelId, messageId: m.messageId, kind: m.kind, length: m.length, attachments: m.attachments, at },
    });
    if (m.kind !== 'create') return;
    const st = stateOf(ing, ctx);
    const hour = hourOf(at);
    const key = `${m.userId}|${m.channelId}|${hour.getTime()}`;
    const h = st.hourly.get(key) ?? { guildId: ctx.guildId, userId: m.userId, channelId: m.channelId, hour, count: 0 };
    h.count++;
    st.hourly.set(key, h);
    const c = st.counts.get(m.userId) ?? { userId: m.userId, count: 0, last: at };
    c.count++;
    c.last = at;
    st.counts.set(m.userId, c);
  });
}

export interface VoiceFlags {
  channelId?: string | null | undefined;
  mute: boolean;
  deaf: boolean;
}

export function recordVoiceState(
  ing: ActivityIngestor,
  ctx: ServiceContext,
  change: { userId: string; before?: VoiceFlags | undefined; after?: VoiceFlags | undefined },
): void {
  safe(ctx, 'vocal', () => {
    const at = ctx.now();
    const { userId } = change;
    const from = change.before?.channelId ?? undefined;
    const to = change.after?.channelId ?? undefined;
    const ev = (kind: string, channelId: string | undefined, fromChannelId?: string) =>
      ing.enqueue({ table: 'voiceEvent', data: { guildId: ctx.guildId, userId, kind, channelId: channelId ?? null, fromChannelId: fromChannelId ?? null, origin: 'discord', at } });
    const st = stateOf(ing, ctx);
    const run = (fn: () => Promise<void>) => {
      st.chain = st.chain.then(fn).catch((e: unknown) => ctx.logger.warn({ err: e }, 'activité : session vocale en échec'));
    };
    if (!from && to) {
      ev('join', to);
      run(() => openSession(ctx, userId, to, at));
    } else if (from && !to) {
      ev('leave', from);
      run(() => closeSession(ctx, userId, at));
    } else if (from && to && from !== to) {
      ev('move', to, from);
      run(async () => {
        await closeSession(ctx, userId, at);
        await openSession(ctx, userId, to, at);
      });
    } else if (to && change.before && change.after) {
      if (change.before.mute !== change.after.mute) ev(change.after.mute ? 'mute' : 'unmute', to);
      if (change.before.deaf !== change.after.deaf) ev(change.after.deaf ? 'deaf' : 'undeaf', to);
    }
  });
}

async function openSession(ctx: ServiceContext, userId: string, channelId: string, at: Date): Promise<void> {
  await closeSession(ctx, userId, at); // jamais deux sessions ouvertes pour un même membre
  await ctx.prisma.voiceSession.create({ data: { guildId: ctx.guildId, userId, channelId, startedAt: at, origin: 'discord' } });
}

async function closeSession(ctx: ServiceContext, userId: string, at: Date): Promise<void> {
  const open = await ctx.prisma.voiceSession.findMany({ where: { guildId: ctx.guildId, userId, endedAt: null } });
  for (const s of open) {
    const durationSec = Math.max(0, Math.round((at.getTime() - s.startedAt.getTime()) / 1000));
    await ctx.prisma.voiceSession.update({ where: { id: s.id }, data: { endedAt: at, durationSec, origin: 'inferred' } });
  }
}

/** Au démarrage : ferme les sessions restées ouvertes à la dernière activité connue (déduction, marquée `inferred`). */
export async function closeOrphanVoiceSessions(ctx: ServiceContext): Promise<number> {
  const open = await ctx.prisma.voiceSession.findMany({ where: { guildId: ctx.guildId, endedAt: null } });
  for (const s of open) {
    const last = await ctx.prisma.voiceEvent.findFirst({ where: { guildId: ctx.guildId, userId: s.userId, at: { gte: s.startedAt } }, orderBy: { at: 'desc' } });
    const endedAt = last?.at ?? s.startedAt;
    await ctx.prisma.voiceSession.update({
      where: { id: s.id },
      data: { endedAt, durationSec: Math.max(0, Math.round((endedAt.getTime() - s.startedAt.getTime()) / 1000)), origin: 'inferred' },
    });
  }
  return open.length;
}

/** Au démarrage : rouvre une session pour chaque membre déjà en vocal (début = démarrage du bot, donc approximatif). */
export async function reopenPresentVoiceSessions(ctx: ServiceContext): Promise<number> {
  const present = await ctx.gateway.listVoiceStates();
  for (const v of present) {
    await ctx.prisma.voiceSession.create({ data: { guildId: ctx.guildId, userId: v.userId, channelId: v.channelId, startedAt: ctx.now(), origin: 'inferred' } });
  }
  return present.length;
}

export function recordRoleDiff(
  ing: ActivityIngestor,
  ctx: ServiceContext,
  d: { userId: string; added: string[]; removed: string[]; actorId?: string | undefined },
): void {
  safe(ctx, 'rôles', () => {
    const at = ctx.now();
    const row = (roleId: string, kind: 'add' | 'remove') => ({ guildId: ctx.guildId, userId: d.userId, roleId, kind, actorId: d.actorId ?? null, origin: 'discord', at });
    for (const r of d.added) ing.enqueue({ table: 'roleChange', data: row(r, 'add') });
    for (const r of d.removed) ing.enqueue({ table: 'roleChange', data: row(r, 'remove') });
  });
}

export function recordNicknameChange(
  ing: ActivityIngestor,
  ctx: ServiceContext,
  d: { userId: string; oldNick?: string | null | undefined; newNick?: string | null | undefined; actorId?: string | undefined },
): void {
  safe(ctx, 'pseudonyme', () => {
    ing.enqueue({
      table: 'nicknameChange',
      data: { guildId: ctx.guildId, userId: d.userId, oldNick: d.oldNick ?? null, newNick: d.newNick ?? null, actorId: d.actorId ?? null, origin: 'discord', at: ctx.now() },
    });
  });
}

/** `rejoin` si le membre est déjà connu avec une date de départ : à appeler AVANT la mise à jour du profil. */
export async function recordMemberLifecycle(
  ing: ActivityIngestor,
  ctx: ServiceContext,
  d: { userId: string; kind: 'join' | 'leave' },
): Promise<void> {
  try {
    let type: string = d.kind === 'join' ? 'member.join' : 'member.leave';
    if (d.kind === 'join') {
      const p = await ctx.prisma.memberProfile.findUnique({ where: { guildId_userId: { guildId: ctx.guildId, userId: d.userId } } });
      if (p?.leftAt) type = 'member.rejoin';
    }
    ing.enqueue({ table: 'activityEvent', data: { guildId: ctx.guildId, userId: d.userId, type, origin: 'discord', at: ctx.now() } });
  } catch (e) {
    ctx.logger.warn({ err: e }, 'activité : cycle de vie ignoré');
  }
}
