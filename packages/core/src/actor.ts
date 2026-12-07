export type ActorSource = 'dashboard' | 'discord' | 'automod' | 'system';

export interface Actor {
  source: ActorSource;
  discordUserId: string;
  ip?: string | undefined;
  userAgent?: string | undefined;
}

export const SYSTEM_ACTOR: Actor = { source: 'system', discordUserId: 'system' };
