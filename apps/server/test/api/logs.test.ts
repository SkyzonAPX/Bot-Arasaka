import { FakeGateway } from '@arasaka/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_URL, createHarness, type Harness } from '../helpers/harness';

let h: Harness;
beforeAll(async () => {
  const gw = new FakeGateway({
    ownerId: 'discord-owner',
    botId: 'bot',
    roles: [{ id: 'r-mod', name: 'Mod', position: 5 }, { id: 'r-bot', name: 'Bot', position: 20 }, { id: 'r-admin', name: 'Admin', position: 10, permissions: ['Administrator'] }],
    members: [{ id: 'bot', roleIds: ['r-bot'], isBot: true }, { id: 'discord-owner' }, { id: 'dmod', roleIds: ['r-mod'] }, { id: 'dadmin', roleIds: ['r-admin'] }],
    channels: [{ id: '11111', name: 'logs', type: 'text' }],
  });
  h = await createHarness({ gateway: gw, realAccess: true });
  await h.db.prisma.discordRoleMapping.createMany({
    data: [
      { guildId: 'g1', discordRoleId: 'r-mod', roleName: 'MODERATOR' },
      { guildId: 'g1', discordRoleId: 'r-admin', roleName: 'ADMIN' },
    ],
  });
  await h.db.prisma.logEntry.create({ data: { guildId: 'g1', category: 'ban', summary: '=HYPERLINK("x")' } });
});
afterAll(() => h.close());

async function session(id: string) {
  h.user.current = { id, username: id };
  const { cookies, csrf } = await h.login();
  return { cookie: cookies, origin: PUBLIC_URL, 'x-csrf-token': csrf };
}

describe('routes logs et configuration', () => {
  it('liste les logs', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/logs?category=ban', headers: await session('dadmin') });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ total: number }>().total).toBe(1);
  });

  it('exporte en CSV sans injection de formule', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/logs/export?format=csv', headers: await session('dadmin') });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.body).toContain(`'=HYPERLINK`);
  });

  it('un Modérateur ne peut pas modifier la configuration (403)', async () => {
    const headers = await session('dmod');
    const res = await h.app.inject({ method: 'PUT', url: '/api/v1/config/logging', headers, payload: { enabled: false } });
    expect(res.statusCode).toBe(403);
  });

  it('un Administrateur modifie la configuration ; patch invalide → 400', async () => {
    const headers = await session('dadmin');
    const ok = await h.app.inject({ method: 'PUT', url: '/api/v1/config/logging', headers, payload: { channels: { ban: '11111' } } });
    expect(ok.statusCode).toBe(200);
    const bad = await h.app.inject({ method: 'PUT', url: '/api/v1/config/logging', headers, payload: { retentionDays: 0 } });
    expect(bad.statusCode).toBe(400);
    const unknown = await h.app.inject({ method: 'PUT', url: '/api/v1/config/nope', headers, payload: {} });
    expect(unknown.statusCode).toBe(400);
  });
});

describe('routes automodération', () => {
  it('un Modérateur ne peut pas créer de règle (403) mais peut lire', async () => {
    const headers = await session('dmod');
    const create = await h.app.inject({ method: 'POST', url: '/api/v1/automod/rules', headers, payload: { name: 'x', type: 'length' } });
    expect(create.statusCode).toBe(403);
    const list = await h.app.inject({ method: 'GET', url: '/api/v1/automod/rules', headers });
    expect(list.statusCode).toBe(200);
  });

  it('un Administrateur crée une règle (simulation) ; regex dangereuse → 400', async () => {
    const headers = await session('dadmin');
    const ok = await h.app.inject({ method: 'POST', url: '/api/v1/automod/rules', headers, payload: { name: 'long', type: 'length', config: { maxLength: 800 } } });
    expect(ok.statusCode).toBe(201);
    expect(ok.json<{ simulate: boolean; enabled: boolean }>()).toMatchObject({ simulate: true, enabled: false });
    const evil = await h.app.inject({ method: 'POST', url: '/api/v1/automod/rules', headers, payload: { name: 'evil', type: 'blacklist', config: { regex: ['(a+)+$'] } } });
    expect(evil.statusCode).toBe(400);
  });
});

describe('routes sécurité', () => {
  it('un Modérateur reçoit 403 sur le verrouillage d’urgence et le niveau', async () => {
    const headers = await session('dmod');
    expect((await h.app.inject({ method: 'POST', url: '/api/v1/security/lockdown', headers, payload: {} })).statusCode).toBe(403);
    expect((await h.app.inject({ method: 'POST', url: '/api/v1/security/level', headers, payload: { level: 'enhanced' } })).statusCode).toBe(403);
  });

  it('un Administrateur peut changer le niveau, puis verrouiller et lever', async () => {
    const headers = await session('dadmin');
    expect((await h.app.inject({ method: 'POST', url: '/api/v1/security/level', headers, payload: { level: 'enhanced' } })).statusCode).toBe(200);
    expect((await h.app.inject({ method: 'POST', url: '/api/v1/security/level', headers, payload: { level: 'inconnu' } })).statusCode).toBe(400);
    expect((await h.app.inject({ method: 'POST', url: '/api/v1/security/lockdown', headers, payload: {} })).statusCode).toBe(200);
    const state = await h.app.inject({ method: 'GET', url: '/api/v1/security', headers });
    expect(state.json<{ level: string }>().level).toBe('lockdown');
    expect((await h.app.inject({ method: 'POST', url: '/api/v1/security/lockdown/lift', headers, payload: {} })).statusCode).toBe(200);
  });
});

describe('santé', () => {
  it('GET /api/v1/health est public et vérifie la base', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });
});
