import { maybeSendWeeklyReport, purgeExpired, syncAllMembers, takeMemberSnapshot, type ServiceContext } from '@arasaka/core';

const HOUR_MS = 60 * 60 * 1000;

/** Resynchronise les membres au démarrage puis prend un instantané toutes les heures. */
export function startMemberSnapshots(ctx: ServiceContext): () => void {
  const run = async (): Promise<void> => {
    try {
      await syncAllMembers(ctx);
      await takeMemberSnapshot(ctx);
      await purgeExpired(ctx);
      await maybeSendWeeklyReport(ctx);
    } catch (error) {
      ctx.logger.error({ err: error }, 'instantané des membres en erreur');
    }
  };
  const first = setTimeout(() => void run(), 10_000);
  const timer = setInterval(() => void run(), HOUR_MS);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
