import { EVENT_PERMISSIONS, ForbiddenError } from '@arasaka/core';
import type { FastifyInstance } from 'fastify';
import { requireSession } from './auth/guard';
import type { ApiDeps } from './types';

const REVALIDATE_MS = 60_000;

/** Flux temps réel (le plugin @fastify/websocket est enregistré à la racine par buildApp) : authentifié par la session, origine vérifiée, événements filtrés par permission. */
export function registerWebSocket(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const allowedOrigin = new URL(deps.config.publicUrl).origin;

  app.get(
    '/api/v1/ws',
    {
      websocket: true,
      preValidation: async (req) => {
        if (req.headers.origin !== allowedOrigin) throw new ForbiddenError('Origine refusée.');
        await guard(req);
      },
    },
    (socket, req) => {
      let grants = req.auth!.grants;
      const sessionUserId = req.auth!.user.id;

      const off = deps.ctx.bus.onAny((event) => {
        const needed = EVENT_PERMISSIONS[event.type];
        if (needed && !grants.has(needed)) return;
        socket.send(JSON.stringify({ type: event.type, at: event.at.toISOString(), data: event.data }));
      });

      // Les droits peuvent être retirés pendant la connexion : revalidation périodique.
      const timer = setInterval(() => {
        void deps.accessResolver(sessionUserId).then((access) => {
          if (!access.allowed) socket.close(4403, 'accès retiré');
          else grants = access.grants;
        });
      }, REVALIDATE_MS);
      timer.unref();

      socket.on('message', () => undefined);
      socket.on('close', () => {
        off();
        clearInterval(timer);
      });
    },
  );
}
