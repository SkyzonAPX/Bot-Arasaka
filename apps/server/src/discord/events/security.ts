import { onChannelCreate, onMentionWave, onPermissionChange, onRoleCreate, type ServiceContext } from '@arasaka/core';
import { Events, type Client } from 'discord.js';

export function registerSecurityEvents(client: Client, ctx: ServiceContext): void {
  const guard = (label: string, fn: () => Promise<void>) =>
    void fn().catch((error: unknown) => ctx.logger.error({ err: error }, `sécurité (${label}) en échec`));

  client.on(Events.ChannelCreate, (c) => c.guildId === ctx.guildId && guard('salon', () => onChannelCreate(ctx, c.id)));
  client.on(Events.GuildRoleCreate, (r) => r.guild.id === ctx.guildId && guard('rôle', () => onRoleCreate(ctx, r.id)));
  client.on(Events.GuildRoleUpdate, (before, after) => {
    if (after.guild.id !== ctx.guildId) return;
    const gained = after.permissions.toArray().filter((p) => !before.permissions.has(p));
    if (gained.length > 0) guard('permissions', () => onPermissionChange(ctx, { roleId: after.id, roleName: after.name, gained }));
  });
  client.on(Events.MessageCreate, (m) => {
    if (m.guildId !== ctx.guildId || m.author.bot) return;
    const mentionCount = m.mentions.users.size + m.mentions.roles.size + (m.mentions.everyone ? 5 : 0);
    if (mentionCount >= 3) guard('mentions', () => onMentionWave(ctx, { userId: m.author.id, mentionCount, channelId: m.channelId }));
  });
}
