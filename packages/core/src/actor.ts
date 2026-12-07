export type ActorSource = 'dashboard' | 'discord' | 'automod' | 'system';

export interface Actor {
  source: ActorSource;
  discordUserId: string;
  ip?: string | undefined;
  userAgent?: string | undefined;
  /** Relie les entrées d'audit issues d'une même opération (action groupée, remplacement de rôles). */
  correlationId?: string | undefined;
  /** Identifiant de la commande ou de la requête d'origine. */
  commandId?: string | undefined;
}

export const SYSTEM_ACTOR: Actor = { source: 'system', discordUserId: 'system' };
