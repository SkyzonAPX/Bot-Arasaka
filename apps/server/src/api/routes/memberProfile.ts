import {
  addTag, assignCase, deleteMemberMessage, purgeMemberMessages, exportMembers, getEffectivePermissions, getMemberActivity, getMemberAnalytics, getTimeline,
  listMemberMessages, listNicknameChanges, listRoleChanges, lookupMembers, listVoiceSessions, removeTag, replaceRoles, searchMembers, setMemberCategory,
  setTrustLevel, setWatchStatus,
} from '@arasaka/core';
import {
  analyticsQuerySchema, assignCaseBodySchema, beforeQuerySchema, categoryBodySchema, memberListQuerySchema, purgeMemberMessagesBodySchema,
  replaceRolesBodySchema, tagsBodySchema, timelineQuerySchema, trustBodySchema, watchBodySchema,
} from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireSession } from '../auth/guard';
import { BULK_LIMIT, EXPORT_LIMIT } from './limits';
import type { ApiDeps } from '../types';

const strip = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Dossier du membre : recherche avancée, données internes, fil d'activité et statistiques. */
export function registerMemberProfileRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;
  type P = { Params: { id: string } };

  app.get('/api/v1/members', { preHandler: guard }, (req) => {
    const { cursor, limit, withTotal, ...filter } = memberListQuerySchema.parse(req.query);
    return searchMembers(ctx, req.auth!.actor, strip(filter), { cursor, limit, withTotal });
  });

  app.get('/api/v1/members/lookup', { preHandler: guard }, async (req) => {
    const { ids } = z.object({ ids: z.string().max(3000).default('') }).parse(req.query);
    return { members: await lookupMembers(ctx, req.auth!.actor, ids.split(',').map((i) => i.trim()).filter(Boolean)) };
  });

  app.get('/api/v1/members/export', { preHandler: guard, ...EXPORT_LIMIT }, async (req, reply) => {
    const { cursor: _c, limit: _l, withTotal: _w, ...filter } = memberListQuerySchema.parse(req.query);
    const out = await exportMembers(ctx, req.auth!.actor, strip(filter));
    return reply
      .header('content-type', out.contentType)
      .header('content-disposition', `attachment; filename="${out.filename}"`)
      .header('x-content-type-options', 'nosniff')
      .send(out.body);
  });

  app.put<P>('/api/v1/members/:id/tags', { preHandler: guard }, async (req) => {
    const body = tagsBodySchema.parse(req.body);
    let tags: string[] = [];
    for (const tag of body.add) tags = await addTag(ctx, req.auth!.actor, { userId: req.params.id, tag });
    for (const tag of body.remove) tags = await removeTag(ctx, req.auth!.actor, { userId: req.params.id, tag });
    return { tags };
  });
  app.put<P>('/api/v1/members/:id/category', { preHandler: guard }, async (req, reply) => {
    await setMemberCategory(ctx, req.auth!.actor, { userId: req.params.id, ...categoryBodySchema.parse(req.body) });
    return reply.status(204).send();
  });
  app.put<P>('/api/v1/members/:id/trust', { preHandler: guard }, async (req, reply) => {
    await setTrustLevel(ctx, req.auth!.actor, { userId: req.params.id, ...trustBodySchema.parse(req.body) });
    return reply.status(204).send();
  });
  app.put<P>('/api/v1/members/:id/watch', { preHandler: guard }, async (req, reply) => {
    await setWatchStatus(ctx, req.auth!.actor, { userId: req.params.id, ...watchBodySchema.parse(req.body) });
    return reply.status(204).send();
  });
  app.put<P>('/api/v1/members/:id/roles', { preHandler: guard }, (req) =>
    replaceRoles(ctx, req.auth!.actor, { userId: req.params.id, ...replaceRolesBodySchema.parse(req.body) }),
  );
  app.put<{ Params: { caseId: string } }>('/api/v1/cases/:caseId/assignee', { preHandler: guard }, async (req, reply) => {
    await assignCase(ctx, req.auth!.actor, { caseId: req.params.caseId, ...assignCaseBodySchema.parse(req.body) });
    return reply.status(204).send();
  });

  app.get<P>('/api/v1/members/:id/permissions', { preHandler: guard }, (req) => getEffectivePermissions(ctx, req.auth!.actor, req.params.id));
  app.get<P>('/api/v1/members/:id/timeline', { preHandler: guard }, (req) =>
    getTimeline(ctx, req.auth!.actor, req.params.id, strip(timelineQuerySchema.parse(req.query))),
  );
  app.get<P>('/api/v1/members/:id/analytics', { preHandler: guard }, (req) => {
    const { from, to, compareFrom, compareTo } = analyticsQuerySchema.parse(req.query);
    return getMemberAnalytics(ctx, req.auth!.actor, req.params.id, { from, to, compareTo: compareFrom && compareTo ? { from: compareFrom, to: compareTo } : undefined });
  });
  app.get<P>('/api/v1/members/:id/activity', { preHandler: guard }, (req) => getMemberActivity(ctx, req.auth!.actor, req.params.id));
  app.get<P>('/api/v1/members/:id/messages', { preHandler: guard }, (req) => listMemberMessages(ctx, req.auth!.actor, req.params.id, strip(beforeQuerySchema.parse(req.query))));
  app.post<P>('/api/v1/members/:id/messages/purge', { preHandler: guard, ...BULK_LIMIT }, (req) =>
    purgeMemberMessages(ctx, req.auth!.actor, req.params.id, strip(purgeMemberMessagesBodySchema.parse(req.body))),
  );
  app.delete<{ Params: { id: string; messageId: string } }>('/api/v1/members/:id/messages/:messageId', { preHandler: guard, ...BULK_LIMIT }, (req) =>
    deleteMemberMessage(ctx, req.auth!.actor, req.params.id, req.params.messageId),
  );
  app.get<P>('/api/v1/members/:id/voice', { preHandler: guard }, (req) => listVoiceSessions(ctx, req.auth!.actor, req.params.id, strip(beforeQuerySchema.parse(req.query))));
  app.get<P>('/api/v1/members/:id/roles-history', { preHandler: guard }, (req) => listRoleChanges(ctx, req.auth!.actor, req.params.id, strip(beforeQuerySchema.parse(req.query))));
  app.get<P>('/api/v1/members/:id/nicknames', { preHandler: guard }, (req) => listNicknameChanges(ctx, req.auth!.actor, req.params.id, strip(beforeQuerySchema.parse(req.query))));
}
