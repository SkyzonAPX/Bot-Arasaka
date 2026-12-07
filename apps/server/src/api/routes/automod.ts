import { createRule, deleteRule, listHits, listRules, testRule, updateRule } from '@arasaka/core';
import { AUTOMOD_RULE_LABELS } from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

const hitsQuery = z.object({
  page: z.coerce.number().int().min(0).default(0),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  userId: z.string().max(40).optional(),
  simulated: z.enum(['true', 'false']).optional(),
});

export function registerAutomodRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;

  app.get('/api/v1/automod/rules', { preHandler: guard }, async (req) => ({ rules: await listRules(ctx, req.auth!.actor), labels: AUTOMOD_RULE_LABELS }));
  app.post('/api/v1/automod/rules', { preHandler: guard }, async (req, reply) => reply.status(201).send(await createRule(ctx, req.auth!.actor, req.body)));
  app.patch<{ Params: { id: string } }>('/api/v1/automod/rules/:id', { preHandler: guard }, (req) => updateRule(ctx, req.auth!.actor, req.params.id, req.body));
  app.delete<{ Params: { id: string } }>('/api/v1/automod/rules/:id', { preHandler: guard }, async (req, reply) => {
    await deleteRule(ctx, req.auth!.actor, req.params.id);
    return reply.status(204).send();
  });
  app.post<{ Params: { id: string } }>('/api/v1/automod/rules/:id/test', { preHandler: guard }, (req) => {
    const body = z.object({ content: z.string().min(1).max(4000) }).parse(req.body);
    return testRule(ctx, req.auth!.actor, req.params.id, body.content);
  });
  app.get('/api/v1/automod/hits', { preHandler: guard }, (req) => {
    const q = hitsQuery.parse(req.query);
    return listHits(ctx, req.auth!.actor, { page: q.page, pageSize: q.pageSize }, {
      ...(q.userId ? { userId: q.userId } : {}),
      ...(q.simulated ? { simulated: q.simulated === 'true' } : {}),
    });
  });
}
