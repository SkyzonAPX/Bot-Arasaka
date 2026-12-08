import {
  attachToCase, communityAnalytics, closeCase, getOverview, getSanctionHistory, globalSearch, listCases, listNotifications, markNotificationsSeen, listReports, listSanctions, moderationInsights, resolveReport, sendWeeklyReportNow, openCase, revertSanction,
} from '@arasaka/core';
import { caseBodySchema, revertBodySchema, sanctionQuerySchema } from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

export function registerSanctionRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;

  app.get('/api/v1/overview', { preHandler: guard }, (req) => getOverview(ctx, req.auth!.actor));

  app.get('/api/v1/moderation/insights', { preHandler: guard }, (req) => {
    const q = z.object({ days: z.coerce.number().int().optional(), limit: z.coerce.number().int().optional() }).parse(req.query);
    return moderationInsights(ctx, req.auth!.actor, q);
  });

  app.get('/api/v1/notifications', { preHandler: guard }, (req) => listNotifications(ctx, req.auth!.actor));
  app.post('/api/v1/notifications/seen', { preHandler: guard }, async (req) => {
    await markNotificationsSeen(ctx, req.auth!.actor);
    return { ok: true };
  });

  app.get('/api/v1/reports', { preHandler: guard }, (req) => {
    const { status } = z.object({ status: z.enum(['open', 'handled', 'dismissed']).optional() }).parse(req.query);
    return listReports(ctx, req.auth!.actor, { status });
  });
  app.post<{ Params: { id: string } }>('/api/v1/reports/:id/resolve', { preHandler: guard }, async (req) => {
    const body = z.object({ status: z.enum(['handled', 'dismissed']), resolution: z.string().max(500).optional() }).parse(req.body);
    await resolveReport(ctx, req.auth!.actor, req.params.id, body);
    return { ok: true };
  });
  app.post('/api/v1/reports/weekly/send', { preHandler: guard }, async (req) => {
    await sendWeeklyReportNow(ctx, req.auth!.actor);
    return { ok: true };
  });

  app.get('/api/v1/analytics', { preHandler: guard }, (req) => {
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(400).default(30) }).parse(req.query);
    const to = ctx.now();
    return communityAnalytics(ctx, req.auth!.actor, { from: new Date(to.getTime() - days * 86_400_000), to });
  });

  app.get('/api/v1/search', { preHandler: guard }, (req) => {
    const { q } = z.object({ q: z.string().max(200) }).parse(req.query);
    return globalSearch(ctx, req.auth!.actor, q);
  });

  app.get('/api/v1/sanctions', { preHandler: guard }, (req) => {
    const { page, pageSize, target, ...rest } = sanctionQuerySchema.parse(req.query);
    const filter = Object.fromEntries(Object.entries({ ...rest, targetQuery: target }).filter(([, v]) => v !== undefined));
    return listSanctions(ctx, req.auth!.actor, filter, { page, pageSize });
  });
  app.get<{ Params: { id: string } }>('/api/v1/sanctions/:id', { preHandler: guard }, (req) =>
    getSanctionHistory(ctx, req.auth!.actor, req.params.id),
  );
  app.post<{ Params: { id: string } }>('/api/v1/sanctions/:id/revert', { preHandler: guard }, async (req) => {
    const body = revertBodySchema.parse(req.body ?? {});
    await revertSanction(ctx, req.auth!.actor, req.params.id, body.reason);
    return { ok: true };
  });

  app.get('/api/v1/cases', { preHandler: guard }, (req) => {
    const q = z.object({
      targetId: z.string().max(64).optional(),
      status: z.enum(['open', 'closed']).optional(),
      assignee: z.string().max(64).optional(),
    }).parse(req.query);
    const assigneeId = q.assignee === 'me' ? req.auth!.actor.discordUserId : q.assignee;
    return listCases(ctx, req.auth!.actor, { targetId: q.targetId, status: q.status, assigneeId });
  });
  app.post('/api/v1/cases', { preHandler: guard }, (req) => {
    const body = caseBodySchema.parse(req.body);
    return openCase(ctx, req.auth!.actor, body.title ? { targetId: body.targetId, title: body.title } : { targetId: body.targetId });
  });
  app.post<{ Params: { id: string }; Body: { sanctionId?: string } }>('/api/v1/cases/:id/attach', { preHandler: guard }, async (req) => {
    const sanctionId = String((req.body as { sanctionId?: string } | undefined)?.sanctionId ?? '');
    await attachToCase(ctx, req.auth!.actor, sanctionId, req.params.id);
    return { ok: true };
  });
  app.post<{ Params: { id: string } }>('/api/v1/cases/:id/close', { preHandler: guard }, async (req) => {
    await closeCase(ctx, req.auth!.actor, req.params.id);
    return { ok: true };
  });
}
