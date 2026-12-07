import {
  addNote, addRole, ban, deleteNote, disconnectVoice, executeBulk, getMemberProfile, kick, listMembers,
  prepareBulk, removeRole, sendDirectMessage, setNickname, timeout, unban, untimeout, warn,
  type ServiceContext,
} from '@arasaka/core';
import {
  banBodySchema, bulkExecuteBodySchema, bulkPrepareBodySchema, dmBodySchema, kickBodySchema, memberQuerySchema,
  nicknameBodySchema, noteBodySchema, roleBodySchema, timeoutBodySchema, unbanBodySchema, untimeoutBodySchema, warnBodySchema,
} from '@arasaka/shared';
import type { FastifyInstance } from 'fastify';
import { requireSession } from '../auth/guard';
import type { ApiDeps } from '../types';

const strip = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function registerMemberRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const guard = requireSession(deps);
  const ctx: ServiceContext = deps.ctx;
  const actorOf = (req: { auth?: { actor: import('@arasaka/core').Actor }; ip: string; headers: Record<string, unknown> }) => ({
    ...req.auth!.actor,
    ip: req.ip,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
  });

  app.get('/api/v1/members', { preHandler: guard }, (req) =>
    listMembers(ctx, actorOf(req), strip(memberQuerySchema.parse(req.query))),
  );

  app.post('/api/v1/members/bulk/prepare', { preHandler: guard }, (req) =>
    prepareBulk(ctx, actorOf(req), strip(bulkPrepareBodySchema.parse(req.body))),
  );
  app.post('/api/v1/members/bulk/execute', { preHandler: guard }, (req) =>
    executeBulk(ctx, actorOf(req), bulkExecuteBodySchema.parse(req.body).token),
  );

  app.get<{ Params: { id: string } }>('/api/v1/members/:id', { preHandler: guard }, (req) =>
    getMemberProfile(ctx, actorOf(req), req.params.id),
  );

  type P = { Params: { id: string } };
  app.post<P>('/api/v1/members/:id/warn', { preHandler: guard }, (req) =>
    warn(ctx, actorOf(req), { targetId: req.params.id, ...warnBodySchema.parse(req.body) }),
  );
  app.post<P>('/api/v1/members/:id/timeout', { preHandler: guard }, (req) =>
    timeout(ctx, actorOf(req), strip({ targetId: req.params.id, ...timeoutBodySchema.parse(req.body) })),
  );
  app.post<P>('/api/v1/members/:id/untimeout', { preHandler: guard }, (req) =>
    untimeout(ctx, actorOf(req), strip({ targetId: req.params.id, ...untimeoutBodySchema.parse(req.body ?? {}) })),
  );
  app.post<P>('/api/v1/members/:id/kick', { preHandler: guard }, (req) =>
    kick(ctx, actorOf(req), { targetId: req.params.id, ...kickBodySchema.parse(req.body) }),
  );
  app.post<P>('/api/v1/members/:id/ban', { preHandler: guard }, (req) =>
    ban(ctx, actorOf(req), strip({ targetId: req.params.id, ...banBodySchema.parse(req.body) })),
  );
  app.post<P>('/api/v1/members/:id/unban', { preHandler: guard }, (req) =>
    unban(ctx, actorOf(req), strip({ targetId: req.params.id, ...unbanBodySchema.parse(req.body ?? {}) })),
  );
  app.post<P>('/api/v1/members/:id/role', { preHandler: guard }, (req) => {
    const { mode, ...rest } = roleBodySchema.parse(req.body);
    const input = strip({ targetId: req.params.id, ...rest });
    return mode === 'add' ? addRole(ctx, actorOf(req), input) : removeRole(ctx, actorOf(req), strip({ targetId: req.params.id, roleId: rest.roleId, reason: rest.reason }));
  });
  app.post<P>('/api/v1/members/:id/nickname', { preHandler: guard }, (req) =>
    setNickname(ctx, actorOf(req), strip({ targetId: req.params.id, ...nicknameBodySchema.parse(req.body) })),
  );
  app.post<P>('/api/v1/members/:id/voice-disconnect', { preHandler: guard }, (req) =>
    disconnectVoice(ctx, actorOf(req), { targetId: req.params.id }),
  );
  app.post<P>('/api/v1/members/:id/dm', { preHandler: guard }, (req) =>
    sendDirectMessage(ctx, actorOf(req), { targetId: req.params.id, ...dmBodySchema.parse(req.body) }),
  );
  app.post<P>('/api/v1/members/:id/note', { preHandler: guard }, (req) =>
    addNote(ctx, actorOf(req), { targetId: req.params.id, ...noteBodySchema.parse(req.body) }),
  );
  app.delete<{ Params: { noteId: string } }>('/api/v1/notes/:noteId', { preHandler: guard }, async (req, reply) => {
    await deleteNote(ctx, actorOf(req), req.params.noteId);
    return reply.status(204).send();
  });
}
