import type { AccessDecision, Actor, InternalRoleName, PermissionKey, ServiceContext } from '@arasaka/core';

export type { AccessDecision };

export interface DiscordUserInfo {
  id: string;
  username: string;
  globalName?: string | undefined;
  avatar?: string | undefined;
}

export interface DiscordOAuthClient {
  authorizeUrl(state: string): string;
  exchangeCode(code: string): Promise<{ accessToken: string }>;
  fetchUser(accessToken: string): Promise<DiscordUserInfo>;
}

export type AccessResolver = (discordUserId: string) => Promise<AccessDecision>;

export interface ApiConfig {
  publicUrl: string;
  sessionSecret: string;
}

export interface ApiDeps {
  ctx: ServiceContext;
  config: ApiConfig;
  oauth: DiscordOAuthClient;
  accessResolver: AccessResolver;
  /** Republie les commandes slash (intégrées + personnalisées) sur Discord ; renvoie le nombre de commandes personnalisées. */
  syncCommands?: () => Promise<number>;
}

export interface AuthContext {
  sessionId: string;
  csrfToken: string;
  user: { id: string; username: string; globalName: string | null; avatar: string | null };
  role: InternalRoleName | null;
  grants: ReadonlySet<PermissionKey>;
  actor: Actor;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}
