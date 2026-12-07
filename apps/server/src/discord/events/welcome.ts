import { sendLeave, sendWelcome, type ServiceContext } from '@arasaka/core';
import { Events, type Client } from 'discord.js';

/** Messages de bienvenue et de départ (configurés dans le module « messages »). Les échecs ne remontent jamais. */
export function registerWelcomeEvents(client: Client, ctx: ServiceContext): void {
  const guard = (label: string, fn: () => Promise<void>) =>
    void fn().catch((error: unknown) => ctx.logger.error({ err: error }, `message de ${label} en échec`));
  client.on(Events.GuildMemberAdd, (m) => {
    if (m.guild.id === ctx.guildId && !m.user.bot) guard('bienvenue', () => sendWelcome(ctx, { id: m.id, username: m.user.username }));
  });
  client.on(Events.GuildMemberRemove, (m) => {
    if (m.guild.id === ctx.guildId && !m.user.bot) guard('départ', () => sendLeave(ctx, { id: m.id, username: m.user.username }));
  });
}
