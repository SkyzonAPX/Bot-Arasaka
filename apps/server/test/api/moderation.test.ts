import { FakeGateway } from '@arasaka/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_URL, createHarness, type Harness } from '../helpers/harness';

let h: Harness;

beforeAll(async () => {
  const gw = new FakeGateway({
    ownerId: 'discord-owner',
    botId: 'bot',
    roles: [
      { id: 'r-mod', name: 'Mod', position: 10 },
      { id: 'r-read', name: 'Lecteur', position: 8 },
      { id: 'r-bot', name: 'Bot', position: 30 },
      { id: 'r-member', name: 'Membre', position: 1 },
    ],
    members: [
      { id: 'bot', roleIds: ['r-bot'], isBot: true },
      { id: 'discord-owner' },
      { id: 'dmod', roleIds: ['r-mod'] },
      { id: 'dread', roleIds: ['r-read'] },
      { id: 'target', roleIds: ['r-member'], username: 'Cible' },
    ],
  });
  h = await createHarness({ gateway: gw, realAccess: true });
  await h.db.prisma.discordRoleMapping.createMany({
    data: [
      { guildId: 'g1', discordRoleId: 'r-mod', roleName: 'MODERATOR' },
      { guildId: 'g1', discordRoleId: 'r-read', roleName: 'READER' },
    ],
  });
});
afterAll(() => h.close());

async function session(id: string) {
  h.user.current = { id, username: id };
  const { cookies, csrf } = await h.login();
  return { cookie: cookies, origin: PUBLIC_URL, 'x-csrf-token': csrf };
}
const post = (headers: Record<string, string>, url: string, payload: unknown) =>
  h.app.inject({ method: 'POST', url, headers, payload: payload as object });

describe('routes membres et modération', () => {
  it('Lecteur → 403 sur chaque action en écriture', async () => {
    const headers = await session('dread');
    const calls: [string, unknown][] = [
      ['warn', { reason: 'x' }],
      ['timeout', { durationMs: 60000 }],
      ['untimeout', {}],
      ['kick', { reason: 'x' }],
      ['ban', { reason: 'x' }],
      ['unban', {}],
      ['role', { roleId: 'r-member', mode: 'add' }],
      ['nickname', { nickname: 'a' }],
      ['dm', { content: 'salut' }],
      ['note', { content: 'n' }],
    ];
    for (const [action, body] of calls) {
      const res = await post(headers, `/api/v1/members/target/${action}`, body);
      expect(res.statusCode, action).toBe(403);
    }
    expect(await h.db.prisma.sanction.count()).toBe(0);
  });

  it('Modérateur : warn OK (audit dashboard), ban refusé', async () => {
    const headers = await session('dmod');
    const ok = await post(headers, '/api/v1/members/target/warn', { reason: 'spam' });
    expect(ok.statusCode).toBe(200);
    const audit = await h.db.prisma.auditLog.findFirst({ where: { action: 'moderation.warn' } });
    expect(audit?.source).toBe('dashboard');
    expect(audit?.actorId).toBe('dmod');
    const ban = await post(headers, '/api/v1/members/target/ban', { reason: 'x' });
    expect(ban.statusCode).toBe(403);
  });

  it('corps invalide → 400 avec détails', async () => {
    const headers = await session('dmod');
    const res = await post(headers, '/api/v1/members/target/warn', { reason: '' });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { details: unknown[] } }>().error.details.length).toBeGreaterThan(0);
  });

  it('sans CSRF → 403', async () => {
    const headers = await session('dmod');
    const { 'x-csrf-token': _omit, ...rest } = headers;
    const res = await post(rest, '/api/v1/members/target/warn', { reason: 'x' });
    expect(res.statusCode).toBe(403);
  });

  it('liste les sanctions et la vue d’ensemble à partir des données réelles', async () => {
    const headers = await session('dmod');
    const list = await h.app.inject({ method: 'GET', url: '/api/v1/sanctions?type=WARN', headers });
    expect(list.statusCode).toBe(200);
    expect(list.json<{ total: number }>().total).toBeGreaterThanOrEqual(1);
    const ov = await h.app.inject({ method: 'GET', url: '/api/v1/overview', headers });
    expect(ov.statusCode).toBe(200);
    expect(ov.json<{ activeSanctions: number }>().activeSanctions).toBeGreaterThanOrEqual(1);
  });

  it('actions groupées : prévisualisation puis exécution, jeton à usage unique', async () => {
    const headers = await session('dmod');
    const prep = await post(headers, '/api/v1/members/bulk/prepare', { action: 'warn', targetIds: ['target'], params: { reason: 'raid' } });
    expect(prep.statusCode).toBe(200);
    const { token } = prep.json<{ token: string }>();
    expect((await post(headers, '/api/v1/members/bulk/execute', { token })).statusCode).toBe(200);
    expect((await post(headers, '/api/v1/members/bulk/execute', { token })).statusCode).toBe(400);
  });

  it('un Lecteur voit le profil sans notes ni sanctions', async () => {
    const headers = await session('dread');
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/members/target', headers });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ notes: unknown }>().notes).toBeNull();
  });
});
