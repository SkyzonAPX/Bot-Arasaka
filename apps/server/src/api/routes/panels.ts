import { closePoll, createPoll, createRolePanel, deleteRolePanel, listPolls, listRolePanels } from '@arasaka/core';
import { pollCreateBodySchema, rolePanelCreateBodySchema } from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

export function registerPanelRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;
  type P = { Params: { id: string } };

  app.get('/api/v1/role-panels', { preHandler: guard }, async (req) => ({ items: await listRolePanels(ctx, req.auth!.actor) }));
  app.post('/api/v1/role-panels', { preHandler: guard }, async (req, reply) =>
    reply.status(201).send(await createRolePanel(ctx, req.auth!.actor, rolePanelCreateBodySchema.parse(req.body))),
  );
  app.delete<P>('/api/v1/role-panels/:id', { preHandler: guard }, async (req, reply) => {
    await deleteRolePanel(ctx, req.auth!.actor, req.params.id);
    return reply.status(204).send();
  });

  app.get('/api/v1/polls', { preHandler: guard }, async (req) => ({ items: await listPolls(ctx, req.auth!.actor) }));
  app.post('/api/v1/polls', { preHandler: guard }, async (req, reply) =>
    reply.status(201).send(await createPoll(ctx, req.auth!.actor, pollCreateBodySchema.parse(req.body))),
  );
  app.post<P>('/api/v1/polls/:id/close', { preHandler: guard }, (req) => closePoll(ctx, req.auth!.actor, req.params.id));
}
