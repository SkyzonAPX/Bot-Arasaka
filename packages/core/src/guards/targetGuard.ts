import { HierarchyError, NotFoundError } from '../errors';
import type { DiscordGateway } from '../ports/discordGateway';

/**
 * Vérifie qu'`actorId` peut agir sur `targetId` : la cible doit être strictement
 * sous l'acteur (sauf propriétaire) et sous le bot ; jamais le propriétaire, le bot ou soi-même.
 */
export async function assertCanActOn(
  gateway: DiscordGateway,
  actorId: string,
  targetId: string,
): Promise<void> {
  if (actorId === targetId) {
    throw new HierarchyError('Vous ne pouvez pas appliquer cette action à vous-même.');
  }
  const [bot, actor, target] = await Promise.all([
    gateway.getBotMember(),
    gateway.getMember(actorId),
    gateway.getMember(targetId),
  ]);
  if (!target) throw new NotFoundError('Membre introuvable sur le serveur.');
  if (!actor) throw new NotFoundError('Acteur introuvable sur le serveur.');
  if (target.id === bot.id) throw new HierarchyError('Le bot ne peut pas agir sur lui-même.');
  if (target.isOwner) throw new HierarchyError('Le propriétaire du serveur est protégé.');
  if (!actor.isOwner && target.highestRolePosition >= actor.highestRolePosition) {
    throw new HierarchyError('Ce membre a un rang égal ou supérieur au vôtre.');
  }
  if (target.highestRolePosition >= bot.highestRolePosition) {
    throw new HierarchyError('Ce membre a un rang égal ou supérieur à celui du bot.');
  }
}

/** Variante pour les acteurs non humains (automod, système) : seules les protections du bot s'appliquent. */
export async function assertBotCanActOn(gateway: DiscordGateway, targetId: string): Promise<void> {
  const [bot, target] = await Promise.all([gateway.getBotMember(), gateway.getMember(targetId)]);
  if (!target) throw new NotFoundError('Membre introuvable sur le serveur.');
  if (target.id === bot.id) throw new HierarchyError('Le bot ne peut pas agir sur lui-même.');
  if (target.isOwner) throw new HierarchyError('Le propriétaire du serveur est protégé.');
  if (target.highestRolePosition >= bot.highestRolePosition) {
    throw new HierarchyError('Ce membre a un rang égal ou supérieur à celui du bot.');
  }
}
