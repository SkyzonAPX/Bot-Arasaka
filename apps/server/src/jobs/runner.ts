import { runDueJobs, type JobRegistry, type ServiceContext } from '@arasaka/core';

/** Boucle de tâches planifiées. Exécute immédiatement (rattrapage après arrêt), puis à intervalle régulier. */
export function startJobRunner(ctx: ServiceContext, registry: JobRegistry, intervalMs = 5000): () => void {
  let running = false;
  const tick = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      while ((await runDueJobs(ctx, registry)) > 0) {
        // continue tant qu'il reste des tâches échues
      }
    } catch (error) {
      ctx.logger.error({ err: error }, 'boucle de tâches en erreur');
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  return () => clearInterval(timer);
}
