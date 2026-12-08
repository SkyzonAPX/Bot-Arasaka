import { eraseMemberData } from '@arasaka/core';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import { ERASE_LIMIT } from './limits';
import type { ApiDeps } from '../types';

export function registerPrivacyRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  /** Effacement des données personnelles d'un membre (réservé à `access.manage`). */
  app.post<{ Params: { id: string } }>('/api/v1/privacy/members/:id/erase', { preHandler: guard, ...ERASE_LIMIT }, (req) =>
    eraseMemberData(deps.ctx, req.auth!.actor, req.params.id),
  );
}
