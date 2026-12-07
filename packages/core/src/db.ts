import { Prisma, PrismaClient } from '@prisma/client';

let client: PrismaClient | undefined;

/** Client Prisma unique du processus (utilise DATABASE_URL). */
export function getPrisma(): PrismaClient {
  client ??= new PrismaClient();
  return client;
}

export type Tx = Prisma.TransactionClient;

/**
 * Réserve le prochain numéro de cas d'une guilde. À appeler dans une transaction :
 * l'incrément atomique pose un verrou de ligne sur GuildConfig jusqu'au commit.
 */
export async function nextCaseNumber(tx: Tx, guildId: string): Promise<number> {
  const row = await tx.guildConfig.upsert({
    where: { guildId },
    create: { guildId, caseCounter: 1 },
    update: { caseCounter: { increment: 1 } },
    select: { caseCounter: true },
  });
  return row.caseCounter;
}
