import { ForbiddenError, type Actor } from '@arasaka/core';
import type { FastifyRequest } from 'fastify';
import { AppError } from '@arasaka/core';
import { safeEqual } from './csrf';
import { revokeSession, verifySession } from './sessions';
import type { ApiDeps, AuthContext } from '../types';

export const SESSION_COOKIE = 'arasaka_session';
export const CSRF_COOKIE = 'arasaka_csrf';
export const STATE_COOKIE = 'arasaka_oauth_state';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

class UnauthorizedError extends AppError {
  constructor() {
    super('Authentification requise.', 'UNAUTHENTICATED', 401);
  }
}

export function actorFor(req: FastifyRequest, discordUserId: string): Actor {
  return {
    source: 'dashboard',
    discordUserId,
    ip: req.ip,
    userAgent: req.headers['user-agent'],
    correlationId: req.id,
    commandId: req.id,
  };
}

/** preHandler : session valide, accès toujours autorisé, CSRF sur les requêtes mutantes. */
export function requireSession(deps: ApiDeps) {
  return async (req: FastifyRequest): Promise<void> => {
    const raw = req.cookies[SESSION_COOKIE];
    if (!raw) throw new UnauthorizedError();
    const now = deps.ctx.now();
    const session = await verifySession(deps.ctx.prisma, raw, now);
    if (!session) throw new UnauthorizedError();

    const access = await deps.accessResolver(session.user.id);
    if (!access.allowed) {
      await revokeSession(deps.ctx.prisma, session.id, now);
      throw new ForbiddenError('Accès au dashboard retiré.');
    }
    if (MUTATING.has(req.method)) {
      const header = req.headers['x-csrf-token'];
      if (typeof header !== 'string' || !safeEqual(header, session.csrfToken)) {
        throw new ForbiddenError('Jeton CSRF invalide.');
      }
    }
    const auth: AuthContext = {
      sessionId: session.id,
      csrfToken: session.csrfToken,
      user: session.user,
      role: access.role,
      grants: access.grants,
      actor: actorFor(req, session.user.id),
    };
    req.auth = auth;
  };
}
