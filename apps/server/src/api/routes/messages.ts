import {
  deleteScheduled, deleteTemplate, editBotMessage, listScheduled, listTemplates, saveTemplate, scheduleMessage, sendEmbed,
  setScheduledEnabled, updateScheduledMessage,
} from '@arasaka/core';
import { messageEditBodySchema, messageSendBodySchema, scheduledCreateBodySchema, scheduledPatchBodySchema, templateBodySchema } from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

export function registerMessageRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;
  type P = { Params: { id: string } };

  app.post('/api/v1/messages', { preHandler: guard }, async (req, reply) =>
    reply.status(201).send(await sendEmbed(ctx, req.auth!.actor, messageSendBodySchema.parse(req.body))),
  );
  app.put('/api/v1/messages', { preHandler: guard }, async (req, reply) => {
    await editBotMessage(ctx, req.auth!.actor, messageEditBodySchema.parse(req.body));
    return reply.status(204).send();
  });

  app.get('/api/v1/messages/scheduled', { preHandler: guard }, async (req) => ({ items: await listScheduled(ctx, req.auth!.actor) }));
  app.post('/api/v1/messages/scheduled', { preHandler: guard }, async (req, reply) =>
    reply.status(201).send(await scheduleMessage(ctx, req.auth!.actor, scheduledCreateBodySchema.parse(req.body))),
  );
  app.patch<P>('/api/v1/messages/scheduled/:id', { preHandler: guard }, async (req) => {
    const { enabled, ...patch } = scheduledPatchBodySchema.parse(req.body);
    let row;
    if (Object.keys(patch).length > 0) row = await updateScheduledMessage(ctx, req.auth!.actor, req.params.id, patch);
    if (enabled !== undefined) row = await setScheduledEnabled(ctx, req.auth!.actor, req.params.id, enabled);
    return row ?? {};
  });
  app.delete<P>('/api/v1/messages/scheduled/:id', { preHandler: guard }, async (req, reply) => {
    await deleteScheduled(ctx, req.auth!.actor, req.params.id);
    return reply.status(204).send();
  });

  app.get('/api/v1/messages/templates', { preHandler: guard }, async (req) => ({ items: await listTemplates(ctx, req.auth!.actor) }));
  app.post('/api/v1/messages/templates', { preHandler: guard }, async (req, reply) =>
    reply.status(201).send(await saveTemplate(ctx, req.auth!.actor, templateBodySchema.parse(req.body))),
  );
  app.delete<P>('/api/v1/messages/templates/:id', { preHandler: guard }, async (req, reply) => {
    await deleteTemplate(ctx, req.auth!.actor, req.params.id);
    return reply.status(204).send();
  });
}
