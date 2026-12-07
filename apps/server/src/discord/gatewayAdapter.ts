import {
  DiscordFailureError,
  type DiscordGateway,
  type GatewayChannel,
  type GatewayGuild,
  type GatewayMember,
  type GatewayRole,
  type MessagePayload,
  type RoleInput,
} from '@arasaka/core';
import {
  ChannelType,
  DiscordAPIError,
  type Client,
  type Guild,
  type GuildMember,
  type PermissionResolvable,
  type Role,
  type TextBasedChannel,
} from 'discord.js';

const FRIENDLY: Record<number, string> = {
  50013: 'Le bot n’a pas la permission nécessaire pour cette action.',
  50001: 'Le bot n’a pas accès à cet élément.',
  10007: 'Membre introuvable sur le serveur.',
  10013: 'Utilisateur introuvable.',
  10008: 'Message introuvable.',
  10011: 'Rôle introuvable.',
  10003: 'Salon introuvable.',
};

function wrapError(error: unknown): never {
  if (error instanceof DiscordAPIError) {
    const message = FRIENDLY[Number(error.code)] ?? `Discord a refusé l’action (code ${error.code}).`;
    throw new DiscordFailureError(message, error);
  }
  throw new DiscordFailureError(undefined, error);
}

async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    return wrapError(error);
  }
}

function isUnknown(error: unknown, ...codes: number[]): boolean {
  return error instanceof DiscordAPIError && codes.includes(Number(error.code));
}

function toPayload(payload: MessagePayload) {
  return {
    ...(payload.content !== undefined ? { content: payload.content } : {}),
    ...(payload.embeds ? { embeds: payload.embeds.map((e) => ({
      title: e.title, description: e.description, url: e.url, color: e.color, fields: e.fields,
      footer: e.footer ? { text: e.footer.text, icon_url: e.footer.iconUrl } : undefined,
      image: e.image, thumbnail: e.thumbnail,
      author: e.author ? { name: e.author.name, icon_url: e.author.iconUrl, url: e.author.url } : undefined,
      timestamp: e.timestamp,
    })) } : {}),
    ...(payload.components ? { components: payload.components as never } : {}),
    allowedMentions: { parse: [] as never[], users: payload.allowMentions?.users ?? [], roles: payload.allowMentions?.roles ?? [] },
  };
}

function channelKind(type: ChannelType): GatewayChannel['type'] {
  switch (type) {
    case ChannelType.GuildText:
    case ChannelType.GuildAnnouncement:
      return 'text';
    case ChannelType.GuildVoice:
    case ChannelType.GuildStageVoice:
      return 'voice';
    case ChannelType.GuildCategory:
      return 'category';
    case ChannelType.GuildForum:
      return 'forum';
    default:
      return 'other';
  }
}

/** Implémentation du port DiscordGateway au-dessus de discord.js. */
export class DiscordJsGateway implements DiscordGateway {
  constructor(
    private readonly client: Client,
    private readonly guildId: string,
  ) {}

  private guild(): Promise<Guild> {
    return call(() => this.client.guilds.fetch(this.guildId));
  }

  private mapMember(m: GuildMember, ownerId: string): GatewayMember {
    return {
      id: m.id,
      username: m.user.username,
      displayName: m.displayName,
      nickname: m.nickname ?? undefined,
      avatarUrl: m.displayAvatarURL({ size: 256 }),
      bannerUrl: m.user.bannerURL({ size: 512 }) ?? undefined,
      joinedAt: m.joinedAt ?? undefined,
      accountCreatedAt: m.user.createdAt,
      roleIds: [...m.roles.cache.keys()].filter((id) => id !== this.guildId),
      highestRolePosition: m.roles.highest.position,
      isOwner: m.id === ownerId,
      isBot: m.user.bot,
      timeoutUntil: m.communicationDisabledUntil,
      presence: m.presence?.status === 'invisible' ? 'offline' : (m.presence?.status ?? undefined),
    };
  }

  private mapRole(r: Role): GatewayRole {
    return {
      id: r.id,
      name: r.name,
      color: r.color,
      position: r.position,
      permissions: r.permissions.toArray(),
      managed: r.managed,
      hoist: r.hoist,
      mentionable: r.mentionable,
      memberCount: r.members.size,
    };
  }

  private async textChannel(channelId: string): Promise<TextBasedChannel> {
    const channel = await call(() => this.client.channels.fetch(channelId));
    if (!channel?.isTextBased()) throw new DiscordFailureError('Salon textuel introuvable.');
    return channel;
  }

  async getGuild(): Promise<GatewayGuild> {
    const g = await this.guild();
    return { id: g.id, name: g.name, ownerId: g.ownerId, memberCount: g.memberCount, iconUrl: g.iconURL() ?? undefined };
  }

  async getBotMember(): Promise<GatewayMember> {
    const g = await this.guild();
    const me = g.members.me ?? (await call(() => g.members.fetchMe()));
    return this.mapMember(me, g.ownerId);
  }

  async getMember(userId: string): Promise<GatewayMember | null> {
    const g = await this.guild();
    try {
      return this.mapMember(await g.members.fetch(userId), g.ownerId);
    } catch (error) {
      if (isUnknown(error, 10007, 10013)) return null;
      return wrapError(error);
    }
  }

  async listVoiceStates(): Promise<{ userId: string; channelId: string }[]> {
    const g = await this.guild();
    return [...g.voiceStates.cache.values()]
      .filter((v) => v.channelId && !v.member?.user.bot)
      .map((v) => ({ userId: v.id, channelId: v.channelId as string }));
  }

  async listMembers(options: { query?: string; limit: number }): Promise<GatewayMember[]> {
    const g = await this.guild();
    const limit = Math.min(Math.max(options.limit, 1), 1000);
    const found = options.query
      ? await call(() => g.members.search({ query: options.query as string, limit }))
      : await call(() => g.members.list({ limit }));
    return [...found.values()].map((m) => this.mapMember(m, g.ownerId));
  }

  async isBanned(userId: string): Promise<boolean> {
    const g = await this.guild();
    try {
      await g.bans.fetch({ user: userId, force: true });
      return true;
    } catch (error) {
      if (isUnknown(error, 10026)) return false;
      return wrapError(error);
    }
  }

  async banMember(userId: string, options: { reason?: string; deleteMessageSeconds?: number }): Promise<void> {
    const g = await this.guild();
    await call(() => g.members.ban(userId, { reason: options.reason, deleteMessageSeconds: options.deleteMessageSeconds }));
  }

  async unbanMember(userId: string, reason?: string): Promise<void> {
    const g = await this.guild();
    await call(() => g.bans.remove(userId, reason));
  }

  async kickMember(userId: string, reason?: string): Promise<void> {
    const g = await this.guild();
    await call(() => g.members.kick(userId, reason));
  }

  async timeoutMember(userId: string, until: Date | null, reason?: string): Promise<void> {
    const g = await this.guild();
    const member = await call(() => g.members.fetch(userId));
    await call(() => member.disableCommunicationUntil(until, reason));
  }

  async addRole(userId: string, roleId: string, reason?: string): Promise<void> {
    const g = await this.guild();
    const member = await call(() => g.members.fetch(userId));
    await call(() => member.roles.add(roleId, reason));
  }

  async removeRole(userId: string, roleId: string, reason?: string): Promise<void> {
    const g = await this.guild();
    const member = await call(() => g.members.fetch(userId));
    await call(() => member.roles.remove(roleId, reason));
  }

  async setNickname(userId: string, nickname: string | null, reason?: string): Promise<void> {
    const g = await this.guild();
    const member = await call(() => g.members.fetch(userId));
    await call(() => member.setNickname(nickname, reason));
  }

  async disconnectVoice(userId: string, reason?: string): Promise<void> {
    const g = await this.guild();
    const member = await call(() => g.members.fetch(userId));
    if (!member.voice.channelId) throw new DiscordFailureError('Ce membre n’est pas en vocal.');
    await call(() => member.voice.disconnect(reason));
  }

  async purgeMessages(channelId: string, count: number, options?: { userId?: string }): Promise<number> {
    const channel = await this.textChannel(channelId);
    if (!('bulkDelete' in channel)) throw new DiscordFailureError('Ce salon ne permet pas la suppression en masse.');
    const fetched = await call(() => channel.messages.fetch({ limit: 100 }));
    const picked = [...fetched.values()]
      .filter((m) => !options?.userId || m.author.id === options.userId)
      .slice(0, count);
    if (picked.length === 0) return 0;
    const deleted = await call(() => channel.bulkDelete(picked, true));
    return deleted.size;
  }

  async deleteMessage(channelId: string, messageId: string, reason?: string): Promise<boolean> {
    const channel = await this.textChannel(channelId);
    try {
      await channel.messages.delete(messageId);
      void reason;
      return true;
    } catch (error) {
      if ((error as { code?: number }).code === 10008) return false;
      throw new DiscordFailureError('Suppression du message impossible.', error);
    }
  }

  async getChannelSendState(channelId: string): Promise<'allow' | 'deny' | 'neutral'> {
    const channel = await call(() => this.client.channels.fetch(channelId));
    if (!channel || !('permissionOverwrites' in channel)) throw new DiscordFailureError('Salon introuvable.');
    const g = await this.guild();
    const overwrite = channel.permissionOverwrites.cache.get(g.roles.everyone.id);
    if (overwrite?.deny.has('SendMessages')) return 'deny';
    if (overwrite?.allow.has('SendMessages')) return 'allow';
    return 'neutral';
  }

  async setChannelSendState(channelId: string, state: 'allow' | 'deny' | 'neutral', reason?: string): Promise<void> {
    const channel = await call(() => this.client.channels.fetch(channelId));
    if (!channel || !('permissionOverwrites' in channel)) throw new DiscordFailureError('Salon introuvable.');
    const g = await this.guild();
    const value = state === 'allow' ? true : state === 'deny' ? false : null;
    await call(() => channel.permissionOverwrites.edit(g.roles.everyone, { SendMessages: value }, { reason }));
  }

  async createPrivateChannel(
    input: { name: string; parentId?: string | undefined; topic?: string | undefined; userIds: string[]; roleIds: string[] },
    reason?: string,
  ): Promise<{ id: string }> {
    const g = await this.guild();
    const view = ['ViewChannel', 'SendMessages', 'ReadMessageHistory', 'AttachFiles'] as const;
    const channel = await call(() =>
      g.channels.create({
        name: input.name.slice(0, 90),
        type: ChannelType.GuildText,
        ...(input.parentId ? { parent: input.parentId } : {}),
        ...(input.topic ? { topic: input.topic.slice(0, 1000) } : {}),
        reason,
        permissionOverwrites: [
          { id: g.roles.everyone.id, deny: ['ViewChannel'] },
          { id: this.client.user!.id, allow: [...view, 'ManageChannels'] },
          ...input.userIds.map((id) => ({ id, allow: [...view] })),
          ...input.roleIds.map((id) => ({ id, allow: [...view] })),
        ],
      }),
    );
    return { id: channel.id };
  }

  async setChannelAccess(channelId: string, userId: string, allow: boolean, reason?: string): Promise<void> {
    const channel = await call(() => this.client.channels.fetch(channelId));
    if (!channel || !('permissionOverwrites' in channel)) throw new DiscordFailureError('Salon introuvable.');
    if (allow) await call(() => channel.permissionOverwrites.edit(userId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }, { reason }));
    else await call(() => channel.permissionOverwrites.delete(userId, reason));
  }

  async deleteChannel(channelId: string, reason?: string): Promise<boolean> {
    try {
      const channel = await this.client.channels.fetch(channelId);
      if (!channel) return false;
      await channel.delete(reason);
      return true;
    } catch (error) {
      if (isUnknown(error, 10003)) return false;
      return wrapError(error);
    }
  }

  async setChannelLock(channelId: string, locked: boolean, reason?: string): Promise<void> {
    const channel = await call(() => this.client.channels.fetch(channelId));
    if (!channel || !('permissionOverwrites' in channel)) throw new DiscordFailureError('Salon introuvable.');
    const g = await this.guild();
    await call(() => channel.permissionOverwrites.edit(g.roles.everyone, { SendMessages: locked ? false : null }, { reason }));
  }

  async setSlowmode(channelId: string, seconds: number, reason?: string): Promise<void> {
    const channel = await call(() => this.client.channels.fetch(channelId));
    if (!channel || !('setRateLimitPerUser' in channel)) throw new DiscordFailureError('Ce salon ne supporte pas le mode lent.');
    await call(() => channel.setRateLimitPerUser(seconds, reason));
  }

  async sendDm(userId: string, payload: MessagePayload): Promise<boolean> {
    try {
      const user = await this.client.users.fetch(userId);
      await user.send(toPayload(payload));
      return true;
    } catch (error) {
      if (isUnknown(error, 50007)) return false;
      return wrapError(error);
    }
  }

  async sendMessage(channelId: string, payload: MessagePayload): Promise<{ id: string }> {
    const channel = await this.textChannel(channelId);
    if (!('send' in channel)) throw new DiscordFailureError('Impossible d’écrire dans ce salon.');
    const message = await call(async () => channel.send(toPayload(payload)));
    return { id: message.id };
  }

  async getMessageAuthorId(channelId: string, messageId: string): Promise<string | null> {
    const channel = await this.textChannel(channelId);
    try {
      return (await channel.messages.fetch(messageId)).author.id;
    } catch (error) {
      if (isUnknown(error, 10008)) return null;
      return wrapError(error);
    }
  }

  async editMessage(channelId: string, messageId: string, payload: MessagePayload): Promise<void> {
    const channel = await this.textChannel(channelId);
    await call(() => channel.messages.edit(messageId, toPayload(payload)));
  }

  async listRoles(): Promise<GatewayRole[]> {
    const g = await this.guild();
    const roles = await call(() => g.roles.fetch());
    return [...roles.values()].filter((r) => r.id !== g.id).map((r) => this.mapRole(r));
  }

  async createRole(input: RoleInput, reason?: string): Promise<GatewayRole> {
    const g = await this.guild();
    const role = await call(() =>
      g.roles.create({
        name: input.name,
        color: input.color,
        hoist: input.hoist,
        mentionable: input.mentionable,
        permissions: input.permissions as PermissionResolvable | undefined,
        reason,
      }),
    );
    return this.mapRole(role);
  }

  async editRole(roleId: string, input: RoleInput, reason?: string): Promise<GatewayRole> {
    const g = await this.guild();
    const role = await call(() => g.roles.fetch(roleId));
    if (!role) throw new DiscordFailureError('Rôle introuvable.');
    const edited = await call(() =>
      role.edit({
        name: input.name,
        color: input.color,
        hoist: input.hoist,
        mentionable: input.mentionable,
        permissions: input.permissions as PermissionResolvable | undefined,
        reason,
      }),
    );
    return this.mapRole(edited);
  }

  async listChannels(): Promise<GatewayChannel[]> {
    const g = await this.guild();
    const channels = await call(() => g.channels.fetch());
    return [...channels.values()]
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .map((c) => ({ id: c.id, name: c.name, type: channelKind(c.type), parentId: c.parentId ?? undefined }));
  }
}
