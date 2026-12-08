export interface GatewayGuild {
  id: string;
  name: string;
  ownerId: string;
  memberCount: number;
  iconUrl?: string | undefined;
}

export interface GatewayRole {
  id: string;
  name: string;
  color: number;
  position: number;
  permissions: string[];
  managed: boolean;
  hoist: boolean;
  mentionable: boolean;
  memberCount?: number | undefined;
}

export interface GatewayMember {
  id: string;
  username: string;
  displayName: string;
  nickname?: string | undefined;
  avatarUrl?: string | undefined;
  bannerUrl?: string | undefined;
  joinedAt?: Date | undefined;
  accountCreatedAt: Date;
  roleIds: string[];
  /** Position du rôle le plus haut (0 si aucun rôle). */
  highestRolePosition: number;
  isOwner: boolean;
  isBot: boolean;
  timeoutUntil?: Date | null | undefined;
  presence?: 'online' | 'idle' | 'dnd' | 'offline' | undefined;
}

export interface GatewayChannel {
  id: string;
  name: string;
  type: 'text' | 'voice' | 'category' | 'forum' | 'other';
  parentId?: string | undefined;
  position?: number | undefined;
  topic?: string | undefined;
  nsfw?: boolean | undefined;
  slowmodeSeconds?: number | undefined;
  userLimit?: number | undefined;
  bitrate?: number | undefined;
  /** Salon d'annonces (type `text` côté Discord, avec publication croisée). */
  announcement?: boolean | undefined;
}

export type ChannelCreateKind = 'text' | 'voice' | 'category' | 'forum' | 'announcement';

export interface ChannelCreateInput {
  name: string;
  type: ChannelCreateKind;
  parentId?: string | null | undefined;
  topic?: string | undefined;
  nsfw?: boolean | undefined;
}

export interface ChannelEditInput {
  name?: string | undefined;
  topic?: string | undefined;
  nsfw?: boolean | undefined;
  slowmodeSeconds?: number | undefined;
  /** `null` sort le salon de sa catégorie. */
  parentId?: string | null | undefined;
  position?: number | undefined;
  userLimit?: number | undefined;
  bitrate?: number | undefined;
}

/** Surcharge de permissions d'un rôle ou d'un membre sur un salon. */
export interface ChannelOverwrite {
  id: string;
  kind: 'role' | 'member';
  allow: string[];
  deny: string[];
}

export interface EmbedPayload {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string; iconUrl?: string };
  image?: { url: string };
  thumbnail?: { url: string };
  author?: { name: string; iconUrl?: string; url?: string };
  timestamp?: string;
}

export interface MessagePayload {
  content?: string;
  embeds?: EmbedPayload[];
  /** Boutons / menus : structure opaque interprétée par l'adaptateur. */
  components?: unknown[];
  /** Si absent, l'adaptateur n'autorise aucune mention de masse (@everyone/@here/rôles). */
  allowMentions?: { users?: string[]; roles?: string[] };
}

export interface RoleInput {
  name?: string;
  color?: number;
  hoist?: boolean;
  mentionable?: boolean;
  permissions?: string[];
}

/**
 * Seul point d'accès à Discord pour le `core`. Implémenté par discord.js dans
 * `apps/server`, et par `FakeGateway` dans les tests.
 */
export interface DiscordGateway {
  getGuild(): Promise<GatewayGuild>;
  getBotMember(): Promise<GatewayMember>;
  getMember(userId: string): Promise<GatewayMember | null>;
  listMembers(options: { query?: string; limit: number }): Promise<GatewayMember[]>;

  /** Membres actuellement connectés à un salon vocal. */
  listVoiceStates(): Promise<{ userId: string; channelId: string }[]>;

  isBanned(userId: string): Promise<boolean>;
  banMember(userId: string, options: { reason?: string; deleteMessageSeconds?: number }): Promise<void>;
  unbanMember(userId: string, reason?: string): Promise<void>;
  kickMember(userId: string, reason?: string): Promise<void>;
  /** `until = null` retire le timeout. */
  timeoutMember(userId: string, until: Date | null, reason?: string): Promise<void>;
  addRole(userId: string, roleId: string, reason?: string): Promise<void>;
  removeRole(userId: string, roleId: string, reason?: string): Promise<void>;
  setNickname(userId: string, nickname: string | null, reason?: string): Promise<void>;
  disconnectVoice(userId: string, reason?: string): Promise<void>;

  /** Renvoie le nombre de messages supprimés. */
  purgeMessages(channelId: string, count: number, options?: { userId?: string }): Promise<number>;
  /** Supprime un message ; `false` s'il n'existe déjà plus (jamais d'exception pour ce cas). */
  deleteMessage(channelId: string, messageId: string, reason?: string): Promise<boolean>;
  /** État de la permission « envoyer des messages » de @everyone sur ce salon (pour une restauration exacte). */
  getChannelSendState(channelId: string): Promise<'allow' | 'deny' | 'neutral'>;
  setChannelSendState(channelId: string, state: 'allow' | 'deny' | 'neutral', reason?: string): Promise<void>;
  setChannelLock(channelId: string, locked: boolean, reason?: string): Promise<void>;
  setSlowmode(channelId: string, seconds: number, reason?: string): Promise<void>;

  /** Renvoie `false` si les DM du membre sont fermés (jamais d'exception pour ce cas). */
  sendDm(userId: string, payload: MessagePayload): Promise<boolean>;
  sendMessage(channelId: string, payload: MessagePayload): Promise<{ id: string }>;
  editMessage(channelId: string, messageId: string, payload: MessagePayload): Promise<void>;
  /** Identifiant de l'auteur d'un message ; `null` s'il n'existe plus. */
  getMessageAuthorId(channelId: string, messageId: string): Promise<string | null>;

  listRoles(): Promise<GatewayRole[]>;
  createRole(input: RoleInput, reason?: string): Promise<GatewayRole>;
  editRole(roleId: string, input: RoleInput, reason?: string): Promise<GatewayRole>;
  /** Supprime un rôle ; `false` s'il n'existe déjà plus. */
  deleteRole(roleId: string, reason?: string): Promise<boolean>;
  /** Déplace un rôle à la position donnée dans la hiérarchie. */
  setRolePosition(roleId: string, position: number, reason?: string): Promise<GatewayRole>;
  listChannels(): Promise<GatewayChannel[]>;

  /** Crée un salon textuel visible uniquement des utilisateurs/rôles listés (et du bot). */
  createPrivateChannel(input: { name: string; parentId?: string | undefined; topic?: string | undefined; userIds: string[]; roleIds: string[] }, reason?: string): Promise<{ id: string }>;
  /** Donne ou retire l'accès d'un utilisateur à un salon privé. */
  setChannelAccess(channelId: string, userId: string, allow: boolean, reason?: string): Promise<void>;
  createChannel(input: ChannelCreateInput, reason?: string): Promise<GatewayChannel>;
  editChannel(channelId: string, input: ChannelEditInput, reason?: string): Promise<GatewayChannel>;
  getChannelOverwrites(channelId: string): Promise<ChannelOverwrite[]>;
  /** Remplace la surcharge d'un rôle/membre ; les permissions absentes des deux listes redeviennent « héritées ». */
  setChannelOverwrite(channelId: string, targetId: string, perms: { allow: string[]; deny: string[] }, reason?: string): Promise<void>;
  removeChannelOverwrite(channelId: string, targetId: string, reason?: string): Promise<void>;
  /** Supprime un salon ; `false` s'il n'existe déjà plus. */
  deleteChannel(channelId: string, reason?: string): Promise<boolean>;
}
