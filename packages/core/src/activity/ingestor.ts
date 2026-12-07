import type { ServiceContext } from '../context';

export type IngestTable = 'messageEvent' | 'voiceEvent' | 'roleChange' | 'nicknameChange' | 'activityEvent';
export interface IngestItem {
  table: IngestTable;
  data: object;
  /** Nombre d'échecs d'écriture déjà subis (au-delà de MAX_ATTEMPTS, la ligne est abandonnée et comptée). */
  attempts?: number;
}

const MAX_ATTEMPTS = 5;
export interface IngestOptions {
  flushMs?: number;
  batchSize?: number;
  maxQueue?: number;
}
export interface IngestStats {
  queued: number;
  written: number;
  dropped: number;
  failed: number;
  batches: number;
}

/**
 * File d'écriture asynchrone : les gestionnaires d'événements Discord ne font qu'empiler (synchrone),
 * l'écriture se fait par lots (`createMany`, doublons ignorés). Une erreur remet le lot en file.
 */
export class ActivityIngestor {
  readonly stats: IngestStats = { queued: 0, written: 0, dropped: 0, failed: 0, batches: 0 };
  private queue: IngestItem[] = [];
  private timer: NodeJS.Timeout | undefined;
  private flushing: Promise<void> | undefined;
  private busy = false;
  private readonly hooks: (() => Promise<void>)[] = [];
  private readonly flushMs: number;
  private readonly batchSize: number;
  private readonly maxQueue: number;

  constructor(private readonly ctx: ServiceContext, opts: IngestOptions = {}) {
    this.flushMs = opts.flushMs ?? 1000;
    this.batchSize = opts.batchSize ?? 500;
    this.maxQueue = opts.maxQueue ?? 50_000;
  }

  enqueue(item: IngestItem): boolean {
    if (this.queue.length >= this.maxQueue) {
      this.stats.dropped++;
      return false;
    }
    this.queue.push(item);
    this.stats.queued = this.queue.length;
    return true;
  }

  /** Fonction appelée à chaque flush (agrégats, sessions) : exécutée après l'écriture des lots. */
  onFlush(hook: () => Promise<void>): void {
    this.hooks.push(hook);
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.busy) return; // un flush lent ne s'empile pas
      void this.flush().catch((e: unknown) => this.ctx.logger.warn({ err: e }, 'ingestion: échec du flush'));
    }, this.flushMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.flush();
  }

  flush(): Promise<void> {
    this.flushing = (this.flushing ?? Promise.resolve()).then(() => this.drain());
    return this.flushing;
  }

  private async drain(): Promise<void> {
    this.busy = true;
    try {
      await this.drainQueue();
    } finally {
      this.busy = false;
      for (const hook of this.hooks) {
        try {
          await hook();
        } catch (e) {
          this.ctx.logger.warn({ err: e }, 'ingestion: crochet de flush en échec');
        }
      }
    }
  }

  private async drainQueue(): Promise<void> {
    while (this.queue.length > 0) {
      const batch = this.queue.splice(0, this.batchSize);
      this.stats.queued = this.queue.length;
      const byTable = new Map<IngestTable, IngestItem[]>();
      for (const it of batch) byTable.set(it.table, [...(byTable.get(it.table) ?? []), it]);
      const pending = [...byTable.entries()];
      for (let i = 0; i < pending.length; i++) {
        const [table, items] = pending[i]!;
        const rows = items.map((it) => it.data);
        try {
          const delegate = this.ctx.prisma[table] as unknown as { createMany(a: { data: object[]; skipDuplicates: boolean }): Promise<{ count: number }> };
          this.stats.batches++;
          const res = await delegate.createMany({ data: rows, skipDuplicates: true });
          this.stats.written += res.count;
        } catch (e) {
          // Toutes les lignes non écrites du lot (cette table et les suivantes) retournent en file ; une ligne qui échoue
          // trop souvent est abandonnée et comptée, pour ne pas bloquer la file indéfiniment.
          const unwritten = pending.slice(i).flatMap(([, its]) => its);
          this.stats.failed += unwritten.length;
          this.ctx.logger.warn({ err: e, table }, 'ingestion: lot remis en file');
          const keep: IngestItem[] = [];
          for (const it of unwritten) {
            const attempts = (it.attempts ?? 0) + 1;
            if (attempts >= MAX_ATTEMPTS) {
              this.stats.dropped++;
              this.ctx.logger.error({ table: it.table }, 'ingestion: ligne abandonnée après plusieurs échecs');
            } else keep.push({ ...it, attempts });
          }
          this.queue.unshift(...keep);
          this.stats.queued = this.queue.length;
          return; // réessayé au prochain flush
        }
      }
    }
  }
}
