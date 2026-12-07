import {
  closeOrphanVoiceSessions,
  onMessageTimes,
  recordMemberLifecycle,
  recordMessage,
  recordNicknameChange,
  recordRoleDiff,
  recordVoiceState,
  reopenPresentVoiceSessions,
  type ActivityIngestor,
  type ServiceContext,
} from '@arasaka/core';
import { Events, type Client } from 'discord.js';

/**
 * Enregistre l'activité des membres. Les écouteurs ne font qu'empiler (synchrone) : aucune écriture
 * ne bloque la réception des événements. Le contenu des messages n'est jamais lu : seulement sa longueur.
 */
export function registerActivityEvents(client: Client, ctx: ServiceContext, ing: ActivityIngestor): void {
  const here = (guildId: string | null | undefined) => guildId === ctx.guildId;

  // Détection de rafale : fenêtre glissante en mémoire, la règle (seuils, simulation) est évaluée côté service.
  const recent = new Map<string, number[]>();
  const lastBurstCheck = new Map<string, number>();
  const trackBurst = (userId: string) => {
    const now = Date.now();
    const times = (recent.get(userId) ?? []).filter((t) => now - t < 120_000);
    times.push(now);
    recent.set(userId, times);
    // Le seuil et la fenêtre viennent de la configuration de la règle : le service évalue (5 messages = minimum configurable).
    if (times.length >= 5 && now - (lastBurstCheck.get(userId) ?? 0) > 2_000) {
      lastBurstCheck.set(userId, now);
      void onMessageTimes(ctx, userId, times, now);
    }
    if (recent.size > 5000) recent.clear();
  };

  client.on(Events.MessageCreate, (m) => {
    if (!here(m.guildId)) return;
    recordMessage(ing, ctx, { messageId: m.id, channelId: m.channelId, userId: m.author.id, kind: 'create', length: m.content.length, attachments: m.attachments.size, isBot: m.author.bot });
    if (!m.author.bot) trackBurst(m.author.id);
  });
  client.on(Events.MessageUpdate, (_before, m) => {
    if (!here(m.guildId) || !m.author || m.partial) return;
    recordMessage(ing, ctx, { messageId: m.id, channelId: m.channelId, userId: m.author.id, kind: 'edit', length: m.content.length, attachments: m.attachments.size, isBot: m.author.bot });
  });
  client.on(Events.MessageDelete, (m) => {
    // Un message supprimé non mis en cache n'a plus d'auteur connu : rien n'est enregistré (pas de reconstitution).
    if (!here(m.guildId) || !m.author) return;
    recordMessage(ing, ctx, { messageId: m.id, channelId: m.channelId, userId: m.author.id, kind: 'delete', length: m.partial ? 0 : m.content.length, attachments: m.attachments.size, isBot: m.author.bot });
  });

  client.on(Events.VoiceStateUpdate, (before, after) => {
    if (!here(after.guild.id) || after.member?.user.bot) return;
    const flags = (s: typeof before) => (s.channelId ? { channelId: s.channelId, mute: Boolean(s.selfMute || s.serverMute), deaf: Boolean(s.selfDeaf || s.serverDeaf) } : undefined);
    recordVoiceState(ing, ctx, { userId: after.id, before: flags(before), after: flags(after) });
  });

  client.on(Events.GuildMemberUpdate, (before, after) => {
    if (!here(after.guild.id) || before.partial || after.user.bot) return;
    const added = [...after.roles.cache.keys()].filter((id) => !before.roles.cache.has(id));
    const removed = [...before.roles.cache.keys()].filter((id) => !after.roles.cache.has(id));
    if (added.length > 0 || removed.length > 0) recordRoleDiff(ing, ctx, { userId: after.id, added, removed });
    if (before.nickname !== after.nickname) recordNicknameChange(ing, ctx, { userId: after.id, oldNick: before.nickname, newNick: after.nickname });
  });

  client.on(Events.GuildMemberAdd, (m) => {
    if (here(m.guild.id) && !m.user.bot) void recordMemberLifecycle(ing, ctx, { userId: m.id, kind: 'join' });
  });
  client.on(Events.GuildMemberRemove, (m) => {
    if (here(m.guild.id) && !m.user.bot) void recordMemberLifecycle(ing, ctx, { userId: m.id, kind: 'leave' });
  });

  client.once(Events.ClientReady, () => {
    closeOrphanVoiceSessions(ctx)
      .then(() => reopenPresentVoiceSessions(ctx))
      .catch((e: unknown) => ctx.logger.warn({ err: e }, 'sessions vocales : reprise au démarrage en échec'));
  });
}
