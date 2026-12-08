import { deleteCustomCommand, listCustomCommands, saveCustomCommand, setCustomCommandEnabled } from '@arasaka/core';
import { customCommandPatchSchema } from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

export function registerCustomCommandRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const { ctx } = deps;
  type P = { Params: { id: string } };

  /** Republie les commandes sur Discord ; un échec n'annule pas l'enregistrement (réessayé au prochain démarrage). */
  const sync = async (): Promise<{ synced: boolean; syncError?: string }> => {
    if (!deps.syncCommands) return { synced: false, syncError: 'Publication non disponible.' };
    try {
      await deps.syncCommands();
      return { synced: true };
    } catch (error) {
      ctx.logger.warn({ err: error }, 'publication des commandes en échec');
      return { synced: false, syncError: 'Discord a refusé la publication des commandes (limite quotidienne ou option invalide).' };
    }
  };

  app.get('/api/v1/custom-commands', { preHandler: guard }, async (req) => ({ items: await listCustomCommands(ctx, req.auth!.actor) }));
  app.post('/api/v1/custom-commands', { preHandler: guard }, async (req, reply) => {
    const command = await saveCustomCommand(ctx, req.auth!.actor, null, req.body);
    return reply.status(201).send({ command, ...(await sync()) });
  });
  app.put<P>('/api/v1/custom-commands/:id', { preHandler: guard }, async (req) => {
    const command = await saveCustomCommand(ctx, req.auth!.actor, req.params.id, req.body);
    return { command, ...(await sync()) };
  });
  app.patch<P>('/api/v1/custom-commands/:id', { preHandler: guard }, async (req) => {
    const command = await setCustomCommandEnabled(ctx, req.auth!.actor, req.params.id, customCommandPatchSchema.parse(req.body).enabled);
    return { command, ...(await sync()) };
  });
  app.delete<P>('/api/v1/custom-commands/:id', { preHandler: guard }, async (req, reply) => {
    await deleteCustomCommand(ctx, req.auth!.actor, req.params.id);
    await sync();
    return reply.status(204).send();
  });
}
