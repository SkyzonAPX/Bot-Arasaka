import type { JobRegistry } from '@arasaka/core';

/**
 * Enregistre tous les gestionnaires de tâches. À appeler AVANT `startJobRunner` :
 * une tâche sans gestionnaire est marquée « failed ».
 */
export function registerJobHandlers(_registry: JobRegistry): void {
  // Les modules ajoutent ici leurs gestionnaires (expiration de sanctions, rôles temporaires, annonces…).
}
