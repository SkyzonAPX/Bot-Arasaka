import { DiscordFailureError } from '../errors';
import type {
  ChannelCreateInput,
  ChannelEditInput,
  ChannelOverwrite,
  DiscordGateway,
  GatewayChannel,
  GatewayGuild,
  GatewayMember,
  GatewayRole,
  MessagePayload,
  RoleInput,
} from '../ports/discordGateway';

export interface FakeRoleSeed {
  id: string;
  name: string;
  position: number;
  permissions?: string[];
  managed?: boolean;
  color?: number;
}

export interface FakeMemberSeed {
  id: string;
  roleIds?: string[];
  isBot?: boolean;
  username?: string;
  joinedAt?: Date;
  accountCreatedAt?: Date;
}

export interface FakeGatewayOptions {
  ownerId: string;
  botId: string;
  guildId?: string;
  roles?: FakeRoleSeed[];
  members?: FakeMemberSeed[];
  channels?: GatewayChannel[];
}

export interface RecordedCall {
  method: string;
  args: unknown[];
}

/** Gateway en mémoire pour les tests : applique les effets, enregistre les appels, permet d'injecter des échecs. */
export class FakeGateway implements DiscordGateway {
  readonly calls: RecordedCall[] = [];
  readonly bans = new Set<string>();
  readonly messages: { channelId: string; payload: MessagePayload; id: string }[] = [];
  readonly dms: { userId: string; payload: MessagePayload }[] = [];
  readonly locked = new Set<string>();
  readonly slowmodes = new Map<string, number>();
  readonly closedDms = new Set<string>();
  private readonly failures = new Map<string, Error>();
  private readonly members = new Map<string, GatewayMember>();
  private readonly roles = new Map<string, GatewayRole>();
  private readonly channels: GatewayChannel[];
  private readonly guildId: string;
  private readonly ownerId: string;
  private readonly botId: string;
  private seq = 0;

  constructor(options: FakeGatewayOptions) {
    this.guildId = options.guildId ?? 'guild-1';
    this.ownerId = options.ownerId;
    this.botId = options.botId;
    for (const r of options.roles ?? []) {
      this.roles.set(r.id, {
        id: r.id,
        name: r.name,
        position: r.position,
        permissions: r.permissions ?? [],
        managed: r.managed ?? false,
        color: r.color ?? 0,
        hoist: false,
        mentionable: false,
      });
    }
    for (const m of options.members ?? []) this.addMember(m);
    this.channels = options.channels ?? [];
  }

  addMember(seed: FakeMemberSeed): void {
    const roleIds = seed.roleIds ?? [];
    this.members.set(seed.id, {
      id: seed.id,
      username: seed.username ?? seed.id,
      displayName: seed.username ?? seed.id,
      joinedAt: seed.joinedAt ?? new Date('2024-01-01T00:00:00Z'),
      accountCreatedAt: seed.accountCreatedAt ?? new Date('2020-01-01T00:00:00Z'),
      roleIds: [...roleIds],
      highestRolePosition: this.highest(roleIds),
      isOwner: seed.id === this.ownerId,
      isBot: seed.isBot ?? seed.id === this.botId,
    });
  }

  /** Fait échouer la prochaine invocation de `method` avec `error`. */
  failNext(method: keyof DiscordGateway, error: Error = new DiscordFailureError()): void {
    this.failures.set(method, error);
  }

  callsTo(method: keyof DiscordGateway): RecordedCall[] {
    return this.calls.filter((c) => c.method === method);
  }

  private highest(roleIds: string[]): number {
    return roleIds.reduce((max, id) => Math.max(max, this.roles.get(id)?.position ?? 0), 0);
  }

  private enter(method: string, args: unknown[]): void {
    this.calls.push({ method, args });
    const failure = this.failures.get(method);
    if (failure) {
      this.failures.delete(method);
      throw failure;
    }
  }

  private requireMember(userId: string): GatewayMember {
    const m = this.members.get(userId);
    if (!m) throw new DiscordFailureError('Membre introuvable côté Discord.');
    return m;
  }

  getGuild(): Promise<GatewayGuild> {
    this.enter('getGuild', []);
    return Promise.resolve({
      id: this.guildId,
      name: 'Arasaka',
      ownerId: this.ownerId,
      memberCount: this.members.size,
    });
  }

  getBotMember(): Promise<GatewayMember> {
    return Promise.resolve(this.requireMember(this.botId));
  }

  getMember(userId: string): Promise<GatewayMember | null> {
    this.enter('getMember', [userId]);
    return Promise.resolve(this.members.get(userId) ?? null);
  }

  voiceStates: { userId: string; channelId: string }[] = [];

  listVoiceStates(): Promise<{ userId: string; channelId: string }[]> {
    this.enter('listVoiceStates', []);
    return Promise.resolve([...this.voiceStates]);
  }

  listMembers(options: { query?: string; limit: number }): Promise<GatewayMember[]> {
    this.enter('listMembers', [options]);
    const q = options.query?.toLowerCase();
    const all = [...this.members.values()].filter(
      (m) => !q || m.username.toLowerCase().includes(q) || m.id.includes(q),
    );
    return Promise.resolve(all.slice(0, options.limit));
  }

  isBanned(userId: string): Promise<boolean> {
    this.enter('isBanned', [userId]);
    return Promise.resolve(this.bans.has(userId));
  }

  banMember(userId: string, options: { reason?: string; deleteMessageSeconds?: number }): Promise<void> {
    this.enter('banMember', [userId, options]);
    this.bans.add(userId);
    this.members.delete(userId);
    return Promise.resolve();
  }

  unbanMember(userId: string, reason?: string): Promise<void> {
    this.enter('unbanMember', [userId, reason]);
    if (!this.bans.delete(userId)) throw new DiscordFailureError('Ce membre n’est pas banni.');
    return Promise.resolve();
  }

  kickMember(userId: string, reason?: string): Promise<void> {
    this.enter('kickMember', [userId, reason]);
    this.requireMember(userId);
    this.members.delete(userId);
    return Promise.resolve();
  }

  timeoutMember(userId: string, until: Date | null, reason?: string): Promise<void> {
    this.enter('timeoutMember', [userId, until, reason]);
    this.requireMember(userId).timeoutUntil = until;
    return Promise.resolve();
  }

  addRole(userId: string, roleId: string, reason?: string): Promise<void> {
    this.enter('addRole', [userId, roleId, reason]);
    const m = this.requireMember(userId);
    if (!m.roleIds.includes(roleId)) m.roleIds.push(roleId);
    m.highestRolePosition = this.highest(m.roleIds);
    return Promise.resolve();
  }

  removeRole(userId: string, roleId: string, reason?: string): Promise<void> {
    this.enter('removeRole', [userId, roleId, reason]);
    const m = this.requireMember(userId);
    m.roleIds = m.roleIds.filter((r) => r !== roleId);
    m.highestRolePosition = this.highest(m.roleIds);
    return Promise.resolve();
  }

  setNickname(userId: string, nickname: string | null, reason?: string): Promise<void> {
    this.enter('setNickname', [userId, nickname, reason]);
    const m = this.requireMember(userId);
    m.nickname = nickname ?? undefined;
    m.displayName = nickname ?? m.username;
    return Promise.resolve();
  }

  disconnectVoice(userId: string, reason?: string): Promise<void> {
    this.enter('disconnectVoice', [userId, reason]);
    this.requireMember(userId);
    return Promise.resolve();
  }

  purgeMessages(channelId: string, count: number, options?: { userId?: string }): Promise<number> {
    this.enter('purgeMessages', [channelId, count, options]);
    return Promise.resolve(count);
  }

  readonly sendStates = new Map<string, 'allow' | 'deny' | 'neutral'>();

  getChannelSendState(channelId: string): Promise<'allow' | 'deny' | 'neutral'> {
    this.enter('getChannelSendState', [channelId]);
    return Promise.resolve(this.locked.has(channelId) ? 'deny' : (this.sendStates.get(channelId) ?? 'neutral'));
  }

  setChannelSendState(channelId: string, state: 'allow' | 'deny' | 'neutral', reason?: string): Promise<void> {
    this.enter('setChannelSendState', [channelId, state, reason]);
    if (state === 'deny') this.locked.add(channelId);
    else this.locked.delete(channelId);
    this.sendStates.set(channelId, state);
    return Promise.resolve();
  }

  readonly deletedMessages = new Set<string>();

  deleteMessage(channelId: string, messageId: string, reason?: string): Promise<boolean> {
    this.enter('deleteMessage', [channelId, messageId, reason]);
    if (this.deletedMessages.has(messageId)) return Promise.resolve(false);
    this.deletedMessages.add(messageId);
    return Promise.resolve(true);
  }

  setChannelLock(channelId: string, locked: boolean, reason?: string): Promise<void> {
    this.enter('setChannelLock', [channelId, locked, reason]);
    if (locked) this.locked.add(channelId);
    else this.locked.delete(channelId);
    return Promise.resolve();
  }

  setSlowmode(channelId: string, seconds: number, reason?: string): Promise<void> {
    this.enter('setSlowmode', [channelId, seconds, reason]);
    this.slowmodes.set(channelId, seconds);
    return Promise.resolve();
  }

  sendDm(userId: string, payload: MessagePayload): Promise<boolean> {
    this.enter('sendDm', [userId, payload]);
    if (this.closedDms.has(userId)) return Promise.resolve(false);
    this.dms.push({ userId, payload });
    return Promise.resolve(true);
  }

  sendMessage(channelId: string, payload: MessagePayload): Promise<{ id: string }> {
    this.enter('sendMessage', [channelId, payload]);
    const id = `msg-${++this.seq}`;
    this.messages.push({ channelId, payload, id });
    return Promise.resolve({ id });
  }

  /** Messages écrits par d'autres que le bot (id du message → id de l'auteur). */
  readonly foreignMessages = new Map<string, string>();

  getMessageAuthorId(channelId: string, messageId: string): Promise<string | null> {
    this.enter('getMessageAuthorId', [channelId, messageId]);
    if (this.foreignMessages.has(messageId)) return Promise.resolve(this.foreignMessages.get(messageId) ?? null);
    const sent = this.messages.some((m) => m.id === messageId && m.channelId === channelId);
    return Promise.resolve(sent ? this.botId : null);
  }

  editMessage(channelId: string, messageId: string, payload: MessagePayload): Promise<void> {
    this.enter('editMessage', [channelId, messageId, payload]);
    const msg = this.messages.find((m) => m.id === messageId && m.channelId === channelId);
    if (!msg) throw new DiscordFailureError('Message introuvable.');
    msg.payload = payload;
    return Promise.resolve();
  }

  /** Simule la suppression d'un rôle côté Discord. */
  removeRoleFromGuild(roleId: string): void {
    this.roles.delete(roleId);
  }

  listRoles(): Promise<GatewayRole[]> {
    this.enter('listRoles', []);
    return Promise.resolve([...this.roles.values()]);
  }

  createRole(input: RoleInput, reason?: string): Promise<GatewayRole> {
    this.enter('createRole', [input, reason]);
    const role: GatewayRole = {
      id: `role-${++this.seq}`,
      name: input.name ?? 'nouveau rôle',
      color: input.color ?? 0,
      position: 1,
      permissions: input.permissions ?? [],
      managed: false,
      hoist: input.hoist ?? false,
      mentionable: input.mentionable ?? false,
    };
    this.roles.set(role.id, role);
    return Promise.resolve(role);
  }

  editRole(roleId: string, input: RoleInput, reason?: string): Promise<GatewayRole> {
    this.enter('editRole', [roleId, input, reason]);
    const role = this.roles.get(roleId);
    if (!role) throw new DiscordFailureError('Rôle introuvable.');
    Object.assign(role, input);
    return Promise.resolve(role);
  }

  deleteRole(roleId: string, reason?: string): Promise<boolean> {
    this.enter('deleteRole', [roleId, reason]);
    return Promise.resolve(this.roles.delete(roleId));
  }

  setRolePosition(roleId: string, position: number, reason?: string): Promise<GatewayRole> {
    this.enter('setRolePosition', [roleId, position, reason]);
    const role = this.roles.get(roleId);
    if (!role) throw new DiscordFailureError('Rôle introuvable.');
    role.position = position;
    return Promise.resolve(role);
  }

  readonly overwrites = new Map<string, Map<string, { allow: string[]; deny: string[] }>>();

  createChannel(input: ChannelCreateInput, reason?: string): Promise<GatewayChannel> {
    this.enter('createChannel', [input, reason]);
    const channel: GatewayChannel = {
      id: `ch-${++this.seq}`,
      name: input.name,
      type: input.type === 'announcement' ? 'text' : input.type,
      ...(input.parentId ? { parentId: input.parentId } : {}),
      ...(input.topic !== undefined ? { topic: input.topic } : {}),
      ...(input.nsfw !== undefined ? { nsfw: input.nsfw } : {}),
      position: this.channels.length,
      announcement: input.type === 'announcement',
    };
    this.channels.push(channel);
    return Promise.resolve(channel);
  }

  editChannel(channelId: string, input: ChannelEditInput, reason?: string): Promise<GatewayChannel> {
    this.enter('editChannel', [channelId, input, reason]);
    const channel = this.channels.find((c) => c.id === channelId);
    if (!channel) throw new DiscordFailureError('Salon introuvable.');
    if (input.name !== undefined) channel.name = input.name;
    if (input.topic !== undefined) channel.topic = input.topic;
    if (input.nsfw !== undefined) channel.nsfw = input.nsfw;
    if (input.slowmodeSeconds !== undefined) channel.slowmodeSeconds = input.slowmodeSeconds;
    if (input.userLimit !== undefined) channel.userLimit = input.userLimit;
    if (input.bitrate !== undefined) channel.bitrate = input.bitrate;
    if (input.position !== undefined) channel.position = input.position;
    if (input.parentId !== undefined) {
      if (input.parentId === null) delete channel.parentId;
      else channel.parentId = input.parentId;
    }
    return Promise.resolve(channel);
  }

  getChannelOverwrites(channelId: string): Promise<ChannelOverwrite[]> {
    this.enter('getChannelOverwrites', [channelId]);
    return Promise.resolve([...(this.overwrites.get(channelId) ?? new Map()).entries()].map(([id, p]) => ({ id, kind: 'role' as const, ...p })));
  }

  setChannelOverwrite(channelId: string, targetId: string, perms: { allow: string[]; deny: string[] }, reason?: string): Promise<void> {
    this.enter('setChannelOverwrite', [channelId, targetId, perms, reason]);
    const m = this.overwrites.get(channelId) ?? new Map();
    m.set(targetId, perms);
    this.overwrites.set(channelId, m);
    return Promise.resolve();
  }

  removeChannelOverwrite(channelId: string, targetId: string, reason?: string): Promise<void> {
    this.enter('removeChannelOverwrite', [channelId, targetId, reason]);
    this.overwrites.get(channelId)?.delete(targetId);
    return Promise.resolve();
  }

  readonly channelAccess = new Map<string, Set<string>>();
  readonly deletedChannels = new Set<string>();

  createPrivateChannel(input: { name: string; parentId?: string | undefined; topic?: string | undefined; userIds: string[]; roleIds: string[] }, reason?: string): Promise<{ id: string }> {
    this.enter('createPrivateChannel', [input, reason]);
    const id = `ch-${++this.seq}`;
    this.channels.push({ id, name: input.name, type: 'text', ...(input.parentId ? { parentId: input.parentId } : {}) });
    this.channelAccess.set(id, new Set(input.userIds));
    return Promise.resolve({ id });
  }

  setChannelAccess(channelId: string, userId: string, allow: boolean, reason?: string): Promise<void> {
    this.enter('setChannelAccess', [channelId, userId, allow, reason]);
    const set = this.channelAccess.get(channelId) ?? new Set<string>();
    if (allow) set.add(userId);
    else set.delete(userId);
    this.channelAccess.set(channelId, set);
    return Promise.resolve();
  }

  deleteChannel(channelId: string, reason?: string): Promise<boolean> {
    this.enter('deleteChannel', [channelId, reason]);
    if (this.deletedChannels.has(channelId)) return Promise.resolve(false);
    this.deletedChannels.add(channelId);
    const i = this.channels.findIndex((c) => c.id === channelId);
    if (i >= 0) this.channels.splice(i, 1);
    return Promise.resolve(true);
  }

  listChannels(): Promise<GatewayChannel[]> {
    this.enter('listChannels', []);
    return Promise.resolve(this.channels);
  }
}
