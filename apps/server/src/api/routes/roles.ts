import { createRole, editRole, listManagedChannels, listRoles, lockChannel, setSlowmode, unlockChannel } from '@arasaka/core';
import { channelActionBodySchema, roleCreateBodySchema, roleEditBodySchema, slowmodeBodySchema } from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

const strip = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function registerRoleRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;

  app.get('/api/v1/roles', { preHandler: guard }, async (req) => ({ roles: await listRoles(ctx, req.auth!.actor) }));
  app.post('/api/v1/roles', { preHandler: guard }, async (req, reply) => {
    const created = await createRole(ctx, req.auth!.actor, strip(roleCreateBodySchema.parse(req.body)));
    return reply.status(201).send(created);
  });
  app.patch<{ Params: { id: string } }>('/api/v1/roles/:id', { preHandler: guard }, (req) =>
    editRole(ctx, req.auth!.actor, req.params.id, strip(roleEditBodySchema.parse(req.body))),
  );

  app.get('/api/v1/channels', { preHandler: guard }, async (req) => ({ channels: await listManagedChannels(ctx, req.auth!.actor) }));
  type P = { Params: { id: string } };
  app.post<P>('/api/v1/channels/:id/lock', { preHandler: guard }, (req) =>
    lockChannel(ctx, req.auth!.actor, strip({ channelId: req.params.id, ...channelActionBodySchema.parse(req.body ?? {}) })),
  );
  app.post<P>('/api/v1/channels/:id/unlock', { preHandler: guard }, (req) =>
    unlockChannel(ctx, req.auth!.actor, strip({ channelId: req.params.id, ...channelActionBodySchema.parse(req.body ?? {}) })),
  );
  app.post<P>('/api/v1/channels/:id/slowmode', { preHandler: guard }, (req) =>
    setSlowmode(ctx, req.auth!.actor, { channelId: req.params.id, ...slowmodeBodySchema.parse(req.body) }),
  );
}
