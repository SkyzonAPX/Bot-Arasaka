import { registerMessageJobs, registerPollJobs, registerRoleJobs, registerSanctionJobs, type JobRegistry } from '@arasaka/core';

/**
 * Enregistre tous les gestionnaires de tâches. À appeler AVANT `startJobRunner` :
 * une tâche sans gestionnaire est marquée « failed ».
 */
export function registerJobHandlers(registry: JobRegistry): void {
  registerSanctionJobs(registry);
  registerRoleJobs(registry);
  registerMessageJobs(registry);
  registerPollJobs(registry);
}
