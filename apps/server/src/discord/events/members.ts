import { applyJoinRoles, onMemberJoined, onMemberJoin, onMemberLeave, recordMemberJoin, recordMemberLeave, syncMember, type ServiceContext } from '@arasaka/core';
import { Events, type Client } from 'discord.js';

/** Maintient `MemberProfile` à jour à partir des événements Discord. */
export function registerMemberEvents(client: Client, ctx: ServiceContext): void {
  const guard = (label: string, fn: () => Promise<void>) => {
    fn().catch((error: unknown) => ctx.logger.error({ err: error }, `événement ${label} non traité`));
  };

  client.on(Events.GuildMemberAdd, (member) => {
    if (member.guild.id !== ctx.guildId) return;
    guard('arrivée', async () => {
      const live = await ctx.gateway.getMember(member.id);
      if (live) await recordMemberJoin(ctx, live);
      await applyJoinRoles(ctx, member.id);
      if (live) await onMemberJoin(ctx, { id: live.id, username: live.username, accountCreatedAt: live.accountCreatedAt, isBot: live.isBot });
      if (live) await onMemberJoined(ctx, { id: live.id, username: live.username, accountCreatedAt: live.accountCreatedAt, isBot: live.isBot });
    });
  });

  client.on(Events.GuildMemberRemove, (member) => {
    if (member.guild.id !== ctx.guildId) return;
    guard('départ', async () => {
      await recordMemberLeave(ctx, member.id, member.user.username);
      await onMemberLeave(ctx, member.id);
    });
  });

  client.on(Events.GuildMemberUpdate, (_old, member) => {
    if (member.guild.id !== ctx.guildId) return;
    guard('mise à jour', async () => {
      const live = await ctx.gateway.getMember(member.id);
      if (live) await syncMember(ctx, live);
    });
  });
}
