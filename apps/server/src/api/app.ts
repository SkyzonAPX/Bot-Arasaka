import websocket from '@fastify/websocket';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { registerErrorHandling } from './plugins/errors';
import { registerWebSocket } from './ws';
import { registerSecurity } from './plugins/security';
import { registerAccessRoutes } from './routes/access';
import { registerAuthRoutes } from './routes/auth';
import { registerAutomodRoutes } from './routes/automod';
import { registerDiscordRoutes } from './routes/discord';
import { registerLogRoutes } from './routes/logs';
import { registerAuditRoutes } from './routes/audit';
import { registerMemberProfileRoutes } from './routes/memberProfile';
import { registerMemberRoutes } from './routes/members';
import { registerRoleRoutes } from './routes/roles';
import { registerSecurityRoutes } from './routes/security';
import { registerMessageRoutes } from './routes/messages';
import { registerCustomCommandRoutes } from './routes/customCommands';
import { registerPanelRoutes } from './routes/panels';
import { registerPrivacyRoutes } from './routes/privacy';
import { registerTicketRoutes } from './routes/tickets';
import { registerSanctionRoutes } from './routes/sanctions';
import { registerMeRoutes } from './routes/me';
import type { ApiDeps } from './types';

/** Construit l'application Fastify. Les routes métier sont ajoutées par `registerRoutes` des tâches suivantes. */
export function buildApp(deps: ApiDeps): FastifyInstance {
  const app = Fastify({
    loggerInstance: deps.ctx.logger as unknown as FastifyBaseLogger,
    genReqId: () => randomUUID(),
    trustProxy: true,
  });
  app.addHook('onSend', (req, reply, _payload, done) => {
    void reply.header('x-request-id', req.id);
    done();
  });
  registerErrorHandling(app);
  void app.register(websocket, { options: { maxPayload: 1024 } });
  void app.register(async (instance) => {
    await registerSecurity(instance, deps.config);
    instance.get('/api/v1/health', async (_req, reply) => {
      try {
        await deps.ctx.prisma.$queryRaw`SELECT 1`;
        return { status: 'ok' };
      } catch {
        return reply.status(503).send({ status: 'degraded' });
      }
    });
    registerAuthRoutes(instance, deps);
    registerMeRoutes(instance, deps);
    registerAccessRoutes(instance, deps);
    registerMemberRoutes(instance, deps);
    registerMemberProfileRoutes(instance, deps);
    registerAuditRoutes(instance, deps);
    registerLogRoutes(instance, deps);
    registerRoleRoutes(instance, deps);
    registerAutomodRoutes(instance, deps);
    registerSecurityRoutes(instance, deps);
    registerTicketRoutes(instance, deps);
    registerMessageRoutes(instance, deps);
    registerPanelRoutes(instance, deps);
    registerCustomCommandRoutes(instance, deps);
    registerPrivacyRoutes(instance, deps);
    registerDiscordRoutes(instance, deps);
    registerSanctionRoutes(instance, deps);
    registerWebSocket(instance, deps);
  });
  return app;
}
