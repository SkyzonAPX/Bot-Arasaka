import { compareStaff, exportAudit, exportExpiredAudit, getAuditEntry, listAutomationEvents, periodRange, searchAudit, staffActivity } from '@arasaka/core';
import { auditExportQuerySchema, auditQuerySchema, automationEventsQuerySchema, staffQuerySchema } from '@arasaka/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { requireSession } from '../auth/guard';
import { EXPORT_LIMIT } from './limits';
import type { ApiDeps } from '../types';

const strip = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function download(reply: FastifyReply, out: { contentType: string; filename: string; body: string }) {
  return reply
    .header('content-type', out.contentType)
    .header('content-disposition', `attachment; filename="${out.filename}"`)
    .header('x-content-type-options', 'nosniff')
    .send(out.body);
}

/** Journal d'audit, statistiques du staff et événements d'automatisation. */
export function registerAuditRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;

  app.get('/api/v1/audit', { preHandler: guard }, (req) => searchAudit(ctx, req.auth!.actor, strip(auditQuerySchema.parse(req.query))));
  app.get('/api/v1/audit/export', { preHandler: guard, ...EXPORT_LIMIT }, async (req, reply) => {
    const { format, ...filter } = auditExportQuerySchema.parse(req.query);
    return download(reply, await exportAudit(ctx, req.auth!.actor, strip(filter), format));
  });
  app.get('/api/v1/audit/export-expired', { preHandler: guard, ...EXPORT_LIMIT }, async (req, reply) => download(reply, await exportExpiredAudit(ctx, req.auth!.actor)));
  app.get<{ Params: { id: string } }>('/api/v1/audit/:id', { preHandler: guard }, (req) => getAuditEntry(ctx, req.auth!.actor, req.params.id));

  const range = (q: ReturnType<typeof staffQuerySchema.parse>) => {
    const now = ctx.now();
    if (q.period) return periodRange(q.period, now);
    return { from: q.from ?? periodRange('month', now).from, to: q.to ?? now };
  };
  app.get('/api/v1/staff/activity', { preHandler: guard }, (req) => {
    const q = staffQuerySchema.parse(req.query);
    return staffActivity(ctx, req.auth!.actor, strip({ ...range(q), bucket: q.bucket, actorIds: q.actorIds }));
  });
  app.get('/api/v1/staff/compare', { preHandler: guard }, (req) => {
    const q = staffQuerySchema.parse(req.query);
    return compareStaff(ctx, req.auth!.actor, q.actorIds ?? [], range(q));
  });

  app.get('/api/v1/automations/events', { preHandler: guard }, (req) =>
    listAutomationEvents(ctx, req.auth!.actor, strip(automationEventsQuerySchema.parse(req.query))),
  );
}
