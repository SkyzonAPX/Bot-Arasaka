import { evaluateMessage, type ServiceContext } from '@arasaka/core';
import { Events, type Client } from 'discord.js';

export function registerAutomodEvents(client: Client, ctx: ServiceContext): void {
  client.on(Events.MessageCreate, (m) => {
    if (m.guildId !== ctx.guildId || m.author.bot || m.system || !m.member) return;
    const mentionCount = m.mentions.users.size + m.mentions.roles.size + (m.mentions.everyone ? 1 : 0);
    evaluateMessage(ctx, {
      messageId: m.id,
      channelId: m.channelId,
      authorId: m.author.id,
      content: m.content,
      mentionCount,
      authorRoleIds: [...m.member.roles.cache.keys()],
      accountCreatedAt: m.author.createdAt,
    }).catch((error: unknown) => ctx.logger.error({ err: error }, 'automodération en échec'));
  });
}
