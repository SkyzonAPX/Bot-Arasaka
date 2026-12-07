import type { Prisma } from '@prisma/client';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ForbiddenError } from '../errors';
import type { PermissionKey } from '../permissions';

export interface AuditEntry {
  actor: Actor;
  action: string;
  outcome?: 'success' | 'denied' | 'failed';
  targetId?: string | undefined;
  before?: unknown;
  after?: unknown;
  meta?: unknown;
  reason?: string | undefined;
  oldValue?: unknown;
  newValue?: unknown;
  correlationId?: string | undefined;
}

const SENSITIVE = /token|secret|password|authorization|cookie/i;

/** Copie JSON où toute clé sensible est remplacée par « [Redacted] ». */
export function sanitize(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'object' && v !== null) {
      return Object.fromEntries(
        Object.entries(v).map(([k, val]) => [k, SENSITIVE.test(k) ? '[Redacted]' : walk(val)]),
      );
    }
    return v;
  };
  return walk(value) as Prisma.InputJsonValue;
}

export async function audit(ctx: ServiceContext, entry: AuditEntry): Promise<void> {
  const outcome = entry.outcome ?? 'success';
  await ctx.prisma.auditLog.create({
    data: {
      guildId: ctx.guildId,
      actorId: entry.actor.discordUserId,
      source: entry.actor.source,
      action: entry.action,
      outcome,
      targetId: entry.targetId ?? null,
      before: sanitize(entry.before) ?? undefined,
      after: sanitize(entry.after) ?? undefined,
      meta: sanitize(entry.meta) ?? undefined,
      ip: entry.actor.ip ?? null,
      userAgent: entry.actor.userAgent ?? null,
      reason: entry.reason ?? null,
      oldValue: sanitize(entry.oldValue) ?? undefined,
      newValue: sanitize(entry.newValue) ?? undefined,
      correlationId: entry.correlationId ?? entry.actor.correlationId ?? null,
      commandId: entry.actor.commandId ?? null,
      createdAt: ctx.now(),
    },
  });
  await ctx.bus.emit({
    type: 'audit.recorded',
    guildId: ctx.guildId,
    at: ctx.now(),
    data: {
      action: entry.action,
      actorId: entry.actor.discordUserId,
      outcome,
      ...(entry.targetId ? { targetId: entry.targetId } : {}),
    },
  });
}

/** Lève ForbiddenError (et trace le refus) si l'acteur n'a pas la permission. */
export async function requirePermission(
  ctx: ServiceContext,
  actor: Actor,
  key: PermissionKey,
  context: { targetId?: string } = {},
): Promise<void> {
  const grants = await ctx.grantsFor(actor);
  if (grants.has(key)) return;
  await audit(ctx, {
    actor,
    action: 'permission.denied',
    outcome: 'denied',
    targetId: context.targetId,
    meta: { permission: key },
  });
  throw new ForbiddenError(`Permission requise : ${key}`);
}
