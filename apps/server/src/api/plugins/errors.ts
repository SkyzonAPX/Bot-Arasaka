import { AppError } from '@arasaka/core';
import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error, req, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message } });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION',
          message: 'Données invalides.',
          details: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply
        .status(status)
        .send({ error: { code: status === 429 ? 'RATE_LIMITED' : 'BAD_REQUEST', message: (error as Error).message } });
    }
    req.log.error({ err: error, reqId: req.id }, 'erreur interne');
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Erreur interne.', requestId: req.id } });
  });
  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Route introuvable.' } }),
  );
}
