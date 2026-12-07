import { NotFoundError } from '@arasaka/core';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import { listSessions, revokeSession } from '../auth/sessions';
import type { ApiDeps } from '../types';

export function registerMeRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);

  app.get('/api/v1/me', { preHandler: guard }, (req) => {
    const auth = req.auth!;
    return {
      user: auth.user,
      role: auth.role,
      grants: [...auth.grants],
      csrfToken: auth.csrfToken,
    };
  });

  app.get('/api/v1/me/sessions', { preHandler: guard }, async (req) => {
    const auth = req.auth!;
    const rows = await listSessions(deps.ctx.prisma, auth.user.id, deps.ctx.now());
    return rows.map((r) => ({ ...r, current: r.id === auth.sessionId }));
  });

  app.delete<{ Params: { id: string } }>('/api/v1/me/sessions/:id', { preHandler: guard }, async (req, reply) => {
    const auth = req.auth!;
    const owned = await deps.ctx.prisma.session.findFirst({
      where: { id: req.params.id, userId: auth.user.id },
      select: { id: true },
    });
    if (!owned) throw new NotFoundError('Session introuvable.');
    await revokeSession(deps.ctx.prisma, owned.id, deps.ctx.now());
    return reply.status(204).send();
  });
}
