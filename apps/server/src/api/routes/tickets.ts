import {
  addParticipant, assign, close, createCategory, deleteCategory, getTicket, getTranscriptHtml, listCategories, listTickets,
  publishPanel, removeParticipant, reopen, updateCategory,
} from '@arasaka/core';
import {
  ticketAssignBodySchema, ticketCategoryBodySchema, ticketCategoryPatchSchema, ticketCloseBodySchema, ticketListQuerySchema,
  ticketPanelBodySchema, ticketParticipantBodySchema,
} from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

const strip = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function registerTicketRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;
  type P = { Params: { id: string } };

  app.get('/api/v1/tickets', { preHandler: guard }, (req) => {
    const { page, pageSize, ...filter } = ticketListQuerySchema.parse(req.query);
    return listTickets(ctx, req.auth!.actor, filter, { page, pageSize });
  });
  app.get<P>('/api/v1/tickets/:id', { preHandler: guard }, (req) => getTicket(ctx, req.auth!.actor, req.params.id));
  app.post<P>('/api/v1/tickets/:id/assign', { preHandler: guard }, (req) =>
    assign(ctx, req.auth!.actor, req.params.id, ticketAssignBodySchema.parse(req.body).assigneeId),
  );
  app.post<P>('/api/v1/tickets/:id/participants', { preHandler: guard }, async (req, reply) => {
    await addParticipant(ctx, req.auth!.actor, req.params.id, ticketParticipantBodySchema.parse(req.body).userId);
    return reply.status(204).send();
  });
  app.delete<{ Params: { id: string; userId: string } }>('/api/v1/tickets/:id/participants/:userId', { preHandler: guard }, async (req, reply) => {
    await removeParticipant(ctx, req.auth!.actor, req.params.id, req.params.userId);
    return reply.status(204).send();
  });
  app.post<P>('/api/v1/tickets/:id/close', { preHandler: guard }, (req) =>
    close(ctx, req.auth!.actor, req.params.id, ticketCloseBodySchema.parse(req.body ?? {}).reason),
  );
  app.post<P>('/api/v1/tickets/:id/reopen', { preHandler: guard }, async (req) => (await reopen(ctx, req.auth!.actor, req.params.id)).ticket);
  app.get<P>('/api/v1/tickets/:id/transcript', { preHandler: guard }, async (req, reply) => {
    const html = await getTranscriptHtml(ctx, req.auth!.actor, req.params.id);
    return reply
      .header('content-type', 'text/html; charset=utf-8')
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
      .header('content-disposition', `attachment; filename="ticket-${req.params.id}.html"`)
      .send(html);
  });

  app.get('/api/v1/ticket-categories', { preHandler: guard }, async (req) => ({ categories: await listCategories(ctx, req.auth!.actor) }));
  app.post('/api/v1/ticket-categories', { preHandler: guard }, async (req, reply) =>
    reply.status(201).send(await createCategory(ctx, req.auth!.actor, strip(ticketCategoryBodySchema.parse(req.body)))),
  );
  app.patch<P>('/api/v1/ticket-categories/:id', { preHandler: guard }, (req) =>
    updateCategory(ctx, req.auth!.actor, req.params.id, strip(ticketCategoryPatchSchema.parse(req.body))),
  );
  app.delete<P>('/api/v1/ticket-categories/:id', { preHandler: guard }, async (req, reply) => {
    await deleteCategory(ctx, req.auth!.actor, req.params.id);
    return reply.status(204).send();
  });
  app.post('/api/v1/tickets/panel', { preHandler: guard }, (req) =>
    publishPanel(ctx, req.auth!.actor, ticketPanelBodySchema.parse(req.body).channelId),
  );
}
