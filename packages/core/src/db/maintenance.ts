import type { Prisma, PrismaClient } from '@prisma/client';

/**
 * Exécute `fn` dans une transaction où les tables append-only acceptent UPDATE/DELETE
 * (purge de rétention, effacement). `SET LOCAL` : l'exemption disparaît à la fin de la transaction.
 */
export async function withMaintenance<T>(
  prisma: PrismaClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('arasaka.maintenance', 'on', true)`;
      return fn(tx);
    },
    { timeout: 60_000 },
  );
}
