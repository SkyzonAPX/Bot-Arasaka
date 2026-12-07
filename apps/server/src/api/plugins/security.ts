import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { ForbiddenError } from '@arasaka/core';
import type { FastifyInstance } from 'fastify';
import type { ApiConfig } from '../types';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function registerSecurity(app: FastifyInstance, config: ApiConfig): Promise<void> {
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cookie, { secret: config.sessionSecret });
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });

  const allowedOrigin = new URL(config.publicUrl).origin;
  app.addHook('onRequest', (req, _reply, done) => {
    if (MUTATING.has(req.method) && req.headers.origin !== allowedOrigin) {
      done(new ForbiddenError('Origine de la requête refusée.'));
      return;
    }
    done();
  });
}
