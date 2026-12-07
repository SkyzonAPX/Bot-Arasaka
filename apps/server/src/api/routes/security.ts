import { getSecurityOverview, lockdown, liftLockdown, listSecurityEvents, setProtectionLevel } from '@arasaka/core';
import { PROTECTION_LEVELS } from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

export function registerSecurityRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;

  app.get('/api/v1/security', { preHandler: guard }, (req) => getSecurityOverview(ctx, req.auth!.actor));
  app.get('/api/v1/security/events', { preHandler: guard }, (req) => {
    const q = z.object({ page: z.coerce.number().int().min(0).default(0), pageSize: z.coerce.number().int().min(1).max(100).default(25) }).parse(req.query);
    return listSecurityEvents(ctx, req.auth!.actor, q);
  });
  app.post('/api/v1/security/level', { preHandler: guard }, async (req) => {
    const body = z.object({ level: z.enum(PROTECTION_LEVELS) }).parse(req.body);
    await setProtectionLevel(ctx, req.auth!.actor, body.level);
    return { ok: true };
  });
  app.post('/api/v1/security/lockdown', { preHandler: guard }, async (req) => {
    await lockdown(ctx, req.auth!.actor);
    return { ok: true };
  });
  app.post('/api/v1/security/lockdown/lift', { preHandler: guard }, async (req) => {
    await liftLockdown(ctx, req.auth!.actor);
    return { ok: true };
  });
}
