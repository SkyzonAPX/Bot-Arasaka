import type { FastifyInstance } from 'fastify';
import { EventBus, createLogger, grantsForActor, resolveAccess, type ServiceContext } from '@arasaka/core';
import { FakeGateway, createTestDb } from '@arasaka/core/testing';
import { buildApp } from '../../src/api/app';
import type { AccessDecision, DiscordOAuthClient, DiscordUserInfo } from '../../src/api/types';

export const PUBLIC_URL = 'https://admin.example.com';

export interface Harness {
  app: FastifyInstance;
  db: Awaited<ReturnType<typeof createTestDb>>;
  clock: { now: Date };
  access: { decision: AccessDecision };
  user: { current: DiscordUserInfo };
  login(): Promise<{ cookies: string; csrf: string }>;
  close(): Promise<void>;
}

export async function createHarness(
  options: {
    extra?: (app: FastifyInstance) => void;
    publicUrl?: string;
    gateway?: FakeGateway;
    ownerIds?: string[];
    realAccess?: boolean;
  } = {},
): Promise<Harness> {
  const db = await createTestDb();
  const clock = { now: new Date('2026-01-01T12:00:00Z') };
  const access = {
    decision: { allowed: true, role: 'MODERATOR', grants: new Set(['member.view']) } as AccessDecision,
  };
  const user = { current: { id: 'u1', username: 'alice' } as DiscordUserInfo };
  const oauth: DiscordOAuthClient = {
    authorizeUrl: (state) => `https://discord.test/authorize?state=${state}`,
    exchangeCode: (code) => Promise.resolve({ accessToken: `at-${code}` }),
    fetchUser: () => Promise.resolve(user.current),
  };
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: options.gateway ?? new FakeGateway({ ownerId: 'o', botId: 'b' }),
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: options.ownerIds ?? [],
    now: () => new Date(clock.now),
    grantsFor: (actor) => grantsForActor(ctx, actor),
  };
  const app = buildApp({
    ctx,
    config: { publicUrl: options.publicUrl ?? PUBLIC_URL, sessionSecret: 's'.repeat(40) },
    oauth,
    accessResolver: options.realAccess ? (id) => resolveAccess(ctx, id) : () => Promise.resolve(access.decision),
  });
  options.extra?.(app);
  await app.ready();

  async function login() {
    const start = await app.inject({ method: 'GET', url: '/api/v1/auth/login' });
    const stateCookie = [start.headers['set-cookie']].flat().join(';');
    const state = new URL(start.headers.location as string).searchParams.get('state');
    const cb = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/callback?code=abc&state=${state}`,
      headers: { cookie: stateCookie.split(';')[0] ?? '' },
    });
    const setCookies = [cb.headers['set-cookie']].flat().filter(Boolean) as string[];
    const cookies = setCookies.map((c) => c.split(';')[0]).join('; ');
    const csrf = /arasaka_csrf=([^;]+)/.exec(cookies)?.[1] ?? '';
    return { cookies, csrf };
  }

  return {
    app,
    db,
    clock,
    access,
    user,
    login,
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}
