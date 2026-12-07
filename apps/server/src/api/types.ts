import type { Actor, InternalRoleName, PermissionKey, ServiceContext } from '@arasaka/core';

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

export interface AccessDecision {
  allowed: boolean;
  role: InternalRoleName | null;
  grants: ReadonlySet<PermissionKey>;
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
