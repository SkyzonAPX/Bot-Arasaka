import { Prisma } from '@prisma/client';
import type { ServiceContext } from '../context';

export type JobHandler = (ctx: ServiceContext, payload: unknown) => void | Promise<void>;

export class JobRegistry {
  private readonly handlers = new Map<string, JobHandler>();

  register(type: string, handler: JobHandler): void {
    if (this.handlers.has(type)) throw new Error(`Gestionnaire de tâche « ${type} » déjà enregistré.`);
    this.handlers.set(type, handler);
  }

  get(type: string): JobHandler | undefined {
    return this.handlers.get(type);
  }
}

export interface ScheduleInput {
  type: string;
  runAt: Date;
  payload: unknown;
  /** Une tâche portant déjà cette clé n'est pas dupliquée. */
  dedupeKey?: string;
}

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 20;
const STALE_RUNNING_MS = 5 * 60 * 1000;
const BASE_BACKOFF_MS = 30 * 1000;

export async function schedule(ctx: ServiceContext, input: ScheduleInput): Promise<void> {
  try {
    await ctx.prisma.scheduledJob.create({
      data: {
        guildId: ctx.guildId,
        type: input.type,
        runAt: input.runAt,
        payload: (input.payload ?? {}),
        dedupeKey: input.dedupeKey ?? null,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && input.dedupeKey) {
      // Une tâche en attente ou en cours portant cette clé suffit ; une tâche terminée ou en échec est réarmée.
      await ctx.prisma.scheduledJob.updateMany({
        where: { dedupeKey: input.dedupeKey, status: { in: ['done', 'failed'] } },
        data: { status: 'pending', runAt: input.runAt, payload: (input.payload ?? {}), attempts: 0, lastError: null, lockedAt: null },
      });
      return;
    }
    throw error;
  }
}

/** Annule les tâches en attente portant cette clé (ex. rôle temporaire retiré à la main). */
export async function cancelScheduled(ctx: ServiceContext, dedupeKey: string): Promise<void> {
  await ctx.prisma.scheduledJob.deleteMany({ where: { dedupeKey, status: 'pending' } });
}

interface ClaimedJob {
  id: string;
  type: string;
  payload: unknown;
  attempts: number;
}

// Les colonnes DateTime Prisma sont des `timestamp` sans fuseau, stockés en UTC : on compare à un timestamp UTC.
const ts = (d: Date) => Prisma.sql`CAST(${d.toISOString()} AS timestamp)`;

/**
 * Exécute les tâches échues. Réclamation atomique (`FOR UPDATE SKIP LOCKED`) : deux exécuteurs
 * ne traitent jamais la même tâche. Les tâches échues pendant un arrêt sont rattrapées ici.
 */
export async function runDueJobs(ctx: ServiceContext, registry: JobRegistry): Promise<number> {
  const now = ctx.now();

  await ctx.prisma.$executeRaw`
    UPDATE "ScheduledJob" SET "status" = 'pending'
    WHERE "status" = 'running' AND "guildId" = ${ctx.guildId}
      AND "lockedAt" < ${ts(new Date(now.getTime() - STALE_RUNNING_MS))}`;

  const claimed = await ctx.prisma.$queryRaw<ClaimedJob[]>`
    UPDATE "ScheduledJob"
    SET "status" = 'running', "lockedAt" = ${ts(now)}, "attempts" = "attempts" + 1
    WHERE "id" IN (
      SELECT "id" FROM "ScheduledJob"
      WHERE "status" = 'pending' AND "runAt" <= ${ts(now)} AND "guildId" = ${ctx.guildId}
      ORDER BY "runAt" ASC
      LIMIT ${BATCH_SIZE}
      FOR UPDATE SKIP LOCKED)
    RETURNING "id", "type", "payload", "attempts"`;

  for (const job of claimed) {
    const handler = registry.get(job.type);
    try {
      if (!handler) throw new Error(`Aucun gestionnaire pour la tâche « ${job.type} ».`);
      await handler(ctx, job.payload);
      await ctx.prisma.scheduledJob.update({ where: { id: job.id }, data: { status: 'done', lockedAt: null, lastError: null } });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger.warn({ jobId: job.id, type: job.type, attempts: job.attempts, err: message }, 'échec de tâche planifiée');
      const final = !handler || job.attempts >= MAX_ATTEMPTS;
      await ctx.prisma.scheduledJob.update({
        where: { id: job.id },
        data: final
          ? { status: 'failed', lockedAt: null, lastError: message }
          : {
              status: 'pending',
              lockedAt: null,
              lastError: message,
              runAt: new Date(now.getTime() + BASE_BACKOFF_MS * 2 ** (job.attempts - 1)),
            },
      });
    }
  }
  return claimed.length;
}
