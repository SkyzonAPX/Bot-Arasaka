import { ForbiddenError, ValidationError, audit } from '@arasaka/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { newToken } from '../auth/csrf';
import { CSRF_COOKIE, SESSION_COOKIE, STATE_COOKIE, actorFor, requireSession } from '../auth/guard';
import { SESSION_ABSOLUTE_MS, createSession, revokeSession, verifySession } from '../auth/sessions';
import type { ApiDeps } from '../types';

const callbackQuery = z.object({ code: z.string().min(1), state: z.string().min(1) });

export function registerAuthRoutes(app: FastifyInstance, deps: ApiDeps): void {
  const secure = deps.config.publicUrl.startsWith('https://');
  const base = { path: '/', sameSite: 'lax' as const, secure };

  function clearCookies(reply: FastifyReply): void {
    reply.clearCookie(SESSION_COOKIE, base);
    reply.clearCookie(CSRF_COOKIE, base);
  }

  app.get('/api/v1/auth/login', (_req, reply) => {
    const state = newToken(16);
    reply.setCookie(STATE_COOKIE, state, { ...base, httpOnly: true, signed: true, maxAge: 600 });
    return reply.redirect(deps.oauth.authorizeUrl(state), 302);
  });

  app.get(
    '/api/v1/auth/callback',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const query = callbackQuery.safeParse(req.query);
      const signed = req.cookies[STATE_COOKIE];
      const state = signed ? req.unsignCookie(signed) : null;
      if (!query.success || !state?.valid || state.value !== query.data.state) {
        throw new ValidationError('État OAuth invalide ou expiré.');
      }
      reply.clearCookie(STATE_COOKIE, base);

      const { accessToken } = await deps.oauth.exchangeCode(query.data.code);
      const profile = await deps.oauth.fetchUser(accessToken);
      const access = await deps.accessResolver(profile.id);
      const actor = actorFor(req, profile.id);
      if (!access.allowed) {
        await audit(deps.ctx, { actor, action: 'auth.denied', outcome: 'denied' });
        throw new ForbiddenError('Vous n’avez pas accès à ce dashboard.');
      }

      const now = deps.ctx.now();
      await deps.ctx.prisma.user.upsert({
        where: { id: profile.id },
        create: {
          id: profile.id,
          username: profile.username,
          globalName: profile.globalName ?? null,
          avatar: profile.avatar ?? null,
          lastLoginAt: now,
        },
        update: {
          username: profile.username,
          globalName: profile.globalName ?? null,
          avatar: profile.avatar ?? null,
          lastLoginAt: now,
        },
      });

      // Rotation : une éventuelle session précédente de ce navigateur est révoquée.
      const previous = req.cookies[SESSION_COOKIE];
      if (previous) {
        const old = await verifySession(deps.ctx.prisma, previous, now);
        if (old) await revokeSession(deps.ctx.prisma, old.id, now);
      }

      const created = await createSession(deps.ctx.prisma, profile.id, now, {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });
      const maxAge = Math.floor(SESSION_ABSOLUTE_MS / 1000);
      reply.setCookie(SESSION_COOKIE, created.cookieValue, { ...base, httpOnly: true, maxAge });
      reply.setCookie(CSRF_COOKIE, created.csrfToken, { ...base, httpOnly: false, maxAge });
      await audit(deps.ctx, { actor, action: 'auth.login' });
      return reply.redirect(deps.config.publicUrl, 302);
    },
  );

  const guard = requireSession(deps);

  app.post('/api/v1/auth/logout', { preHandler: guard }, async (req, reply) => {
    const auth = req.auth!;
    await revokeSession(deps.ctx.prisma, auth.sessionId, deps.ctx.now());
    await audit(deps.ctx, { actor: auth.actor, action: 'auth.logout' });
    clearCookies(reply);
    return reply.status(204).send();
  });
}
