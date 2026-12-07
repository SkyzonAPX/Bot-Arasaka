import { recordLog, recordMessageCreate, recordMessageDelete, recordMessageEdit, type ServiceContext } from '@arasaka/core';
import { Events, type Client } from 'discord.js';

/** Événements Discord → journal (messages, salons, rôles, pseudonymes, vocal). Les échecs ne remontent jamais au client. */
export function registerLoggingEvents(client: Client, ctx: ServiceContext): void {
  const guard = (label: string, fn: () => Promise<void>) =>
    void fn().catch((error: unknown) => ctx.logger.error({ err: error }, `journalisation (${label}) en échec`));
  const here = (guildId: string | null | undefined) => guildId === ctx.guildId;

  client.on(Events.MessageCreate, (m) => {
    if (!here(m.guildId)) return;
    guard('message', () =>
      recordMessageCreate(ctx, { messageId: m.id, channelId: m.channelId, authorId: m.author.id, content: m.content, isBot: m.author.bot }),
    );
  });

  client.on(Events.MessageUpdate, (_old, m) => {
    if (!here(m.guildId) || m.partial || !m.author) return;
    guard('modification', () =>
      recordMessageEdit(ctx, { messageId: m.id, channelId: m.channelId, authorId: m.author.id, content: m.content, isBot: m.author.bot }),
    );
  });

  client.on(Events.MessageDelete, (m) => {
    if (!here(m.guildId)) return;
    guard('suppression', () => recordMessageDelete(ctx, { messageId: m.id, channelId: m.channelId }));
  });

  client.on(Events.ChannelCreate, (c) => here(c.guildId) && guard('salon', () => recordLog(ctx, { category: 'channel', targetId: c.id, summary: `Salon créé : #${c.name}` })));
  client.on(Events.ChannelDelete, (c) => 'guildId' in c && here(c.guildId) && guard('salon', () => recordLog(ctx, { category: 'channel', targetId: c.id, summary: `Salon supprimé : #${c.name}` })));
  client.on(Events.GuildRoleCreate, (r) => here(r.guild.id) && guard('rôle', () => recordLog(ctx, { category: 'server_role', targetId: r.id, summary: `Rôle créé : ${r.name}` })));
  client.on(Events.GuildRoleDelete, (r) => here(r.guild.id) && guard('rôle', () => recordLog(ctx, { category: 'server_role', targetId: r.id, summary: `Rôle supprimé : ${r.name}` })));
  client.on(Events.GuildRoleUpdate, (before, after) => {
    if (!here(after.guild.id)) return;
    if (before.permissions.bitfield !== after.permissions.bitfield) {
      guard('permissions', () =>
        recordLog(ctx, {
          category: 'permissions',
          targetId: after.id,
          summary: `Permissions du rôle ${after.name} modifiées`,
          data: { before: before.permissions.toArray(), after: after.permissions.toArray() },
        }),
      );
    } else if (before.name !== after.name) {
      guard('rôle', () => recordLog(ctx, { category: 'server_role', targetId: after.id, summary: `Rôle renommé : ${before.name} → ${after.name}` }));
    }
  });

  client.on(Events.GuildMemberUpdate, (before, after) => {
    if (!here(after.guild.id) || before.partial) return;
    if (before.nickname !== after.nickname) {
      guard('pseudonyme', () =>
        recordLog(ctx, { category: 'nickname', targetId: after.id, summary: `Pseudonyme de <@${after.id}> : ${before.nickname ?? 'aucun'} → ${after.nickname ?? 'aucun'}` }),
      );
    }
    const added = after.roles.cache.filter((r) => !before.roles.cache.has(r.id));
    const removed = before.roles.cache.filter((r) => !after.roles.cache.has(r.id));
    if (added.size > 0 || removed.size > 0) {
      guard('rôles', () =>
        recordLog(ctx, {
          category: 'member_roles',
          targetId: after.id,
          summary: `Rôles de <@${after.id}> : ${[...added.values()].map((r) => `+${r.name}`).concat([...removed.values()].map((r) => `-${r.name}`)).join(' ')}`,
        }),
      );
    }
  });

  client.on(Events.VoiceStateUpdate, (before, after) => {
    if (!here(after.guild.id) || before.channelId === after.channelId || !after.member) return;
    const summary = !before.channelId
      ? `<@${after.id}> a rejoint <#${after.channelId}>`
      : !after.channelId
        ? `<@${after.id}> a quitté <#${before.channelId}>`
        : `<@${after.id}> : <#${before.channelId}> → <#${after.channelId}>`;
    guard('vocal', () => recordLog(ctx, { category: 'voice', targetId: after.id, summary }));
  });
}
