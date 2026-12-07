import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PUBLIC_URL, createHarness, type Harness } from '../helpers/harness';

let h: Harness;
const DAY = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  h = await createHarness({
    extra: (app) => {
      app.get('/api/v1/_boom', () => {
        throw new Error('secret internal detail at /srv/app.ts:12');
      });
    },
  });
});
afterAll(() => h.close());
beforeEach(async () => {
  await h.db.reset();
  h.clock.now = new Date('2026-01-01T12:00:00Z');
  h.access.decision = { allowed: true, role: 'MODERATOR', grants: new Set(['member.view']) };
});

describe('connexion OAuth2', () => {
  it('rejette un callback dont le state est invalide', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/auth/callback?code=x&state=forged' });
    expect(res.statusCode).toBe(400);
  });

  it('refuse un utilisateur sans accès au dashboard', async () => {
    h.access.decision = { allowed: false, role: null, grants: new Set() };
    const start = await h.app.inject({ method: 'GET', url: '/api/v1/auth/login' });
    const state = new URL(start.headers.location as string).searchParams.get('state');
    const cookie = ([start.headers['set-cookie']].flat()[0] ?? '').split(';')[0] ?? '';
    const res = await h.app.inject({
      method: 'GET',
      url: `/api/v1/auth/callback?code=x&state=${state}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(403);
    expect(await h.db.prisma.session.count()).toBe(0);
  });

  it('crée une session et renvoie /me', async () => {
    const { cookies } = await h.login();
    const me = await h.app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: cookies } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ user: { id: 'u1', username: 'alice' }, role: 'MODERATOR', grants: ['member.view'] });
  });

  it('pose des cookies HttpOnly, SameSite=Lax et Secure', async () => {
    const start = await h.app.inject({ method: 'GET', url: '/api/v1/auth/login' });
    const state = new URL(start.headers.location as string).searchParams.get('state');
    const cookie = ([start.headers['set-cookie']].flat()[0] ?? '').split(';')[0] ?? '';
    const cb = await h.app.inject({ method: 'GET', url: `/api/v1/auth/callback?code=x&state=${state}`, headers: { cookie } });
    const session = [cb.headers['set-cookie']].flat().find((c) => c?.startsWith('arasaka_session=')) ?? '';
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=Lax/i);
    expect(session).toMatch(/Secure/i);
  });

  it('limite le débit sur le callback (429)', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 40; i++) {
      const res = await h.app.inject({ method: 'GET', url: '/api/v1/auth/callback?code=x&state=bad', remoteAddress: '9.9.9.9' });
      codes.push(res.statusCode);
    }
    expect(codes).toContain(429);
  });
});

describe('sessions', () => {
  it('refuse une route protégée sans cookie', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/me' });
    expect(res.statusCode).toBe(401);
  });

  it('expire après 7 jours d’inactivité', async () => {
    const { cookies } = await h.login();
    h.clock.now = new Date(h.clock.now.getTime() + 7 * DAY + 1000);
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: cookies } });
    expect(res.statusCode).toBe(401);
  });

  it('prolonge l’inactivité mais plafonne à 30 jours absolus', async () => {
    const { cookies } = await h.login();
    for (let day = 6; day <= 24; day += 6) {
      h.clock.now = new Date(new Date('2026-01-01T12:00:00Z').getTime() + day * DAY);
      const ok = await h.app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: cookies } });
      expect(ok.statusCode).toBe(200);
    }
    h.clock.now = new Date(new Date('2026-01-01T12:00:00Z').getTime() + 30 * DAY + 1000);
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: cookies } });
    expect(res.statusCode).toBe(401);
  });

  it('coupe l’accès immédiatement si les droits sont retirés', async () => {
    const { cookies } = await h.login();
    h.access.decision = { allowed: false, role: null, grants: new Set() };
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: cookies } });
    expect(res.statusCode).toBe(403);
  });

  it('la déconnexion révoque la session', async () => {
    const { cookies, csrf } = await h.login();
    const out = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: cookies, origin: PUBLIC_URL, 'x-csrf-token': csrf },
    });
    expect(out.statusCode).toBe(204);
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: cookies } });
    expect(res.statusCode).toBe(401);
  });

  it('permet de lister et révoquer ses sessions', async () => {
    const first = await h.login();
    const second = await h.login();
    const list = await h.app.inject({ method: 'GET', url: '/api/v1/me/sessions', headers: { cookie: second.cookies } });
    const sessions = list.json<{ id: string; current: boolean }[]>();
    expect(sessions).toHaveLength(2);
    const other = sessions.find((s) => !s.current);
    const del = await h.app.inject({
      method: 'DELETE',
      url: `/api/v1/me/sessions/${other?.id}`,
      headers: { cookie: second.cookies, origin: PUBLIC_URL, 'x-csrf-token': second.csrf },
    });
    expect(del.statusCode).toBe(204);
    const gone = await h.app.inject({ method: 'GET', url: '/api/v1/me', headers: { cookie: first.cookies } });
    expect(gone.statusCode).toBe(401);
  });
});

describe('erreurs', () => {
  it('ne divulgue pas les détails d’une erreur interne', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/_boom' });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('/srv/app.ts');
    expect(res.body).not.toContain('secret internal detail');
    expect(res.json<{ error: { code: string } }>().error.code).toBe('INTERNAL');
  });
});
