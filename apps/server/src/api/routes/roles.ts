import {
  createChannel, createRole, deleteChannel, deleteRole, duplicateRole, editChannel, editRole, getChannelPermissions, listChannelsDetailed, listRoles, lockChannel,
  moveRole, resetChannelPermissions, setChannelPermissions, setSlowmode, unlockChannel,
} from '@arasaka/core';
import {
  channelActionBodySchema, channelCreateBodySchema, channelEditBodySchema, channelOverwriteBodySchema, roleCreateBodySchema, roleDuplicateBodySchema, roleEditBodySchema,
  rolePositionBodySchema, slowmodeBodySchema,
} from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import { BULK_LIMIT } from './limits';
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

  app.delete<{ Params: { id: string } }>('/api/v1/roles/:id', { preHandler: guard, ...BULK_LIMIT }, async (req, reply) => {
    await deleteRole(ctx, req.auth!.actor, req.params.id);
    return reply.status(204).send();
  });
  app.post<{ Params: { id: string } }>('/api/v1/roles/:id/duplicate', { preHandler: guard }, async (req, reply) =>
    reply.status(201).send(await duplicateRole(ctx, req.auth!.actor, req.params.id, strip(roleDuplicateBodySchema.parse(req.body ?? {})))),
  );
  app.put<{ Params: { id: string } }>('/api/v1/roles/:id/position', { preHandler: guard }, (req) =>
    moveRole(ctx, req.auth!.actor, req.params.id, rolePositionBodySchema.parse(req.body).position),
  );

  app.get('/api/v1/channels', { preHandler: guard }, (req) => listChannelsDetailed(ctx, req.auth!.actor));
  app.post('/api/v1/channels', { preHandler: guard }, async (req, reply) => {
    const body = channelCreateBodySchema.parse(req.body);
    return reply.status(201).send(await createChannel(ctx, req.auth!.actor, strip(body)));
  });
  type P = { Params: { id: string } };
  app.patch<P>('/api/v1/channels/:id', { preHandler: guard }, (req) => editChannel(ctx, req.auth!.actor, req.params.id, strip(channelEditBodySchema.parse(req.body))));
  app.delete<P>('/api/v1/channels/:id', { preHandler: guard, ...BULK_LIMIT }, async (req, reply) => {
    await deleteChannel(ctx, req.auth!.actor, req.params.id);
    return reply.status(204).send();
  });
  app.get<P>('/api/v1/channels/:id/permissions', { preHandler: guard }, async (req) => ({ overwrites: await getChannelPermissions(ctx, req.auth!.actor, req.params.id) }));
  app.put<{ Params: { id: string; targetId: string } }>('/api/v1/channels/:id/permissions/:targetId', { preHandler: guard }, async (req) => {
    await setChannelPermissions(ctx, req.auth!.actor, req.params.id, req.params.targetId, channelOverwriteBodySchema.parse(req.body));
    return { ok: true };
  });
  app.delete<{ Params: { id: string; targetId: string } }>('/api/v1/channels/:id/permissions/:targetId', { preHandler: guard }, async (req, reply) => {
    await resetChannelPermissions(ctx, req.auth!.actor, req.params.id, req.params.targetId);
    return reply.status(204).send();
  });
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
