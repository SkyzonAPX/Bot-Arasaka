import { createHash, randomBytes } from 'node:crypto';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { AppError, ForbiddenError, ValidationError } from '../errors';
import { assertCanActOn } from '../guards/targetGuard';
import type { PermissionKey } from '../permissions';
import { audit, requirePermission } from './audit';
import * as moderation from './moderation';

export const MAX_BULK_TARGETS = 25;
export const BULK_TOKEN_TTL_MS = 5 * 60 * 1000;

export type BulkAction = 'warn' | 'timeout' | 'kick' | 'ban' | 'role.add' | 'role.remove';

export interface BulkParams {
  reason?: string;
  durationMs?: number;
  roleId?: string;
}

const BULK_PERMISSION: Record<BulkAction, PermissionKey> = {
  warn: 'member.warn',
  timeout: 'member.timeout',
  kick: 'member.kick',
  ban: 'member.ban',
  'role.add': 'member.role',
  'role.remove': 'member.role',
};

export interface BulkPreviewRow {
  targetId: string;
  username: string | null;
  allowed: boolean;
  problem?: string;
}

export interface BulkResultRow {
  targetId: string;
  ok: boolean;
  caseNumber?: number | undefined;
  error?: string | undefined;
}

export interface BulkResult {
  action: BulkAction;
  succeeded: number;
  failed: number;
  results: BulkResultRow[];
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

function validate(action: BulkAction, params: BulkParams): void {
  if (!(action in BULK_PERMISSION)) throw new ValidationError('Action groupée inconnue.');
  if (['warn', 'kick', 'ban'].includes(action) && !params.reason?.trim()) throw new ValidationError('Un motif est obligatoire.');
  if (action === 'timeout' && !(params.durationMs && params.durationMs > 0)) throw new ValidationError('Une durée est obligatoire.');
  if ((action === 'role.add' || action === 'role.remove') && !params.roleId) throw new ValidationError('Un rôle est obligatoire.');
}

/** Prévisualise une action groupée (aucun effet) et délivre un jeton à usage unique, lié à l'acteur. */
export async function prepareBulk(
  ctx: ServiceContext,
  actor: Actor,
  input: { action: BulkAction; targetIds: string[]; params?: BulkParams },
): Promise<{ token: string; expiresAt: Date; preview: BulkPreviewRow[] }> {
  const params = input.params ?? {};
  validate(input.action, params);
  await requirePermission(ctx, actor, BULK_PERMISSION[input.action]);
  const targetIds = [...new Set(input.targetIds)];
  if (targetIds.length === 0) throw new ValidationError('Sélectionnez au moins un membre.');
  if (targetIds.length > MAX_BULK_TARGETS) {
    throw new ValidationError(`Une action groupée est limitée à ${MAX_BULK_TARGETS} membres.`);
  }

  const preview: BulkPreviewRow[] = [];
  for (const targetId of targetIds) {
    const member = await ctx.gateway.getMember(targetId);
    const username = member?.username ?? null;
    try {
      await assertCanActOn(ctx.gateway, actor.discordUserId, targetId);
      preview.push({ targetId, username, allowed: true });
    } catch (error) {
      preview.push({ targetId, username, allowed: false, problem: error instanceof Error ? error.message : 'Refusé' });
    }
  }

  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(ctx.now().getTime() + BULK_TOKEN_TTL_MS);
  await ctx.prisma.bulkToken.create({
    data: {
      id: hash(token),
      guildId: ctx.guildId,
      actorId: actor.discordUserId,
      action: input.action,
      targetIds,
      params: JSON.parse(JSON.stringify(params)) as Record<string, string | number>,
      expiresAt,
      createdAt: ctx.now(),
    },
  });
  await audit(ctx, { actor, action: 'bulk.prepare', meta: { action: input.action, count: targetIds.length } });
  return { token, expiresAt, preview };
}

/** Exécute l'action liée au jeton : un échec sur une cible n'interrompt pas les autres. */
export async function executeBulk(ctx: ServiceContext, actor: Actor, token: string): Promise<BulkResult> {
  const id = hash(token);
  const row = await ctx.prisma.bulkToken.findFirst({ where: { id, guildId: ctx.guildId } });
  if (!row) throw new ValidationError('Jeton de confirmation invalide.');
  if (row.actorId !== actor.discordUserId) {
    await audit(ctx, { actor, action: 'bulk.execute', outcome: 'denied', meta: { reason: 'token-other-actor' } });
    throw new ForbiddenError('Ce jeton de confirmation appartient à un autre utilisateur.');
  }
  // Consommation atomique : un seul appel concurrent peut réussir.
  const claimed = await ctx.prisma.bulkToken.updateMany({
    where: { id, usedAt: null, expiresAt: { gt: ctx.now() } },
    data: { usedAt: ctx.now() },
  });
  if (claimed.count === 0) {
    throw new ValidationError(row.usedAt ? 'Ce jeton a déjà été utilisé.' : 'Ce jeton a expiré : relancez la prévisualisation.');
  }

  const action = row.action as BulkAction;
  const params = row.params as BulkParams;
  const results: BulkResultRow[] = [];
  for (const targetId of row.targetIds) {
    try {
      const res = await runOne(ctx, actor, action, targetId, params);
      results.push({ targetId, ok: true, caseNumber: res.sanction?.caseNumber });
    } catch (error) {
      results.push({ targetId, ok: false, error: error instanceof AppError ? error.message : 'Erreur inattendue.' });
      if (!(error instanceof AppError)) ctx.logger.error({ err: error, targetId }, 'action groupée : erreur inattendue');
    }
  }
  const succeeded = results.filter((r) => r.ok).length;
  await audit(ctx, { actor, action: 'bulk.execute', meta: { action, total: results.length, succeeded } });
  return { action, succeeded, failed: results.length - succeeded, results };
}

function runOne(ctx: ServiceContext, actor: Actor, action: BulkAction, targetId: string, p: BulkParams) {
  const reason = p.reason ? { reason: p.reason } : {};
  switch (action) {
    case 'warn':
      return moderation.warn(ctx, actor, { targetId, reason: p.reason ?? '' });
    case 'timeout':
      return moderation.timeout(ctx, actor, { targetId, durationMs: p.durationMs ?? 0, ...reason });
    case 'kick':
      return moderation.kick(ctx, actor, { targetId, reason: p.reason ?? '' });
    case 'ban':
      return moderation.ban(ctx, actor, { targetId, reason: p.reason ?? '', durationMs: p.durationMs });
    case 'role.add':
      return moderation.addRole(ctx, actor, { targetId, roleId: p.roleId ?? '', ...reason });
    case 'role.remove':
      return moderation.removeRole(ctx, actor, { targetId, roleId: p.roleId ?? '', ...reason });
  }
}
