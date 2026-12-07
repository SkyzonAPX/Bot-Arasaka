import { grantAccess, isPermissionKey, listAccess, revokeAccess, setRoleMapping } from '@arasaka/core';
import { grantAccessBodySchema, roleMappingBodySchema } from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

export function registerAccessRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;

  app.get('/api/v1/access', { preHandler: guard }, (req) => listAccess(ctx, req.auth!.actor));

  app.put<{ Params: { userId: string } }>('/api/v1/access/users/:userId', { preHandler: guard }, async (req, reply) => {
    const body = grantAccessBodySchema.parse(req.body);
    await grantAccess(ctx, req.auth!.actor, {
      userId: req.params.userId,
      role: body.role,
      overrides: body.overrides
        ? {
            grant: body.overrides.grant.filter(isPermissionKey),
            deny: body.overrides.deny.filter(isPermissionKey),
          }
        : undefined,
    });
    return reply.status(204).send();
  });

  app.delete<{ Params: { userId: string } }>('/api/v1/access/users/:userId', { preHandler: guard }, async (req, reply) => {
    await revokeAccess(ctx, req.auth!.actor, req.params.userId);
    return reply.status(204).send();
  });

  app.put<{ Params: { roleId: string } }>('/api/v1/access/mappings/:roleId', { preHandler: guard }, async (req, reply) => {
    const body = roleMappingBodySchema.parse(req.body);
    await setRoleMapping(ctx, req.auth!.actor, { discordRoleId: req.params.roleId, role: body.role });
    return reply.status(204).send();
  });

  app.delete<{ Params: { roleId: string } }>('/api/v1/access/mappings/:roleId', { preHandler: guard }, async (req, reply) => {
    await setRoleMapping(ctx, req.auth!.actor, { discordRoleId: req.params.roleId, role: null });
    return reply.status(204).send();
  });
}
