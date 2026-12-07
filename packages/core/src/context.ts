import type { PrismaClient } from '@prisma/client';
import type { Actor } from './actor';
import type { EventBus } from './events/bus';
import type { AppLogger } from './logger';
import type { PermissionKey } from './permissions';
import type { DiscordGateway } from './ports/discordGateway';

export interface ServiceContext {
  prisma: PrismaClient;
  gateway: DiscordGateway;
  bus: EventBus;
  logger: AppLogger;
  guildId: string;
  /** Super Administrateurs d'amorçage (OWNER_DISCORD_IDS). */
  ownerIds: readonly string[];
  now(): Date;
  /** Droits effectifs d'un acteur (implémenté par le service d'accès ; `system`/`automod` reçoivent tout). */
  grantsFor(actor: Actor): Promise<ReadonlySet<PermissionKey>>;
}
