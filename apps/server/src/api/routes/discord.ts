import type { FastifyInstance } from 'fastify';
import { requirePermission } from '@arasaka/core';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

/** Listes en lecture seule (rôles, salons) servant aux sélecteurs du tableau de bord. */
export function registerDiscordRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;

  app.get('/api/v1/discord/roles', { preHandler: guard }, async (req) => {
    await requirePermission(ctx, req.auth!.actor, 'member.view');
    const roles = await ctx.gateway.listRoles();
    return { roles: roles.map((r) => ({ id: r.id, name: r.name, color: r.color, position: r.position, managed: r.managed })) };
  });

  app.get('/api/v1/discord/channels', { preHandler: guard }, async (req) => {
    await requirePermission(ctx, req.auth!.actor, 'member.view');
    return { channels: await ctx.gateway.listChannels() };
  });
}
