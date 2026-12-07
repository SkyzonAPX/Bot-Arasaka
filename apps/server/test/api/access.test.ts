import { FakeGateway } from '@arasaka/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_URL, createHarness, type Harness } from '../helpers/harness';

let h: Harness;

beforeAll(async () => {
  const gw = new FakeGateway({
    ownerId: 'discord-owner',
    botId: 'bot',
    roles: [
      { id: 'r-admin', name: 'Admin', position: 10, permissions: ['Administrator'] },
      { id: 'r-mod', name: 'Mod', position: 5 },
      { id: 'r-bot', name: 'Bot', position: 20 },
    ],
    members: [
      { id: 'bot', roleIds: ['r-bot'], isBot: true },
      { id: 'discord-owner' },
      { id: 'dadmin', roleIds: ['r-admin'] },
      { id: 'dmod', roleIds: ['r-mod'] },
      { id: 'target' },
    ],
  });
  h = await createHarness({ gateway: gw, realAccess: true });
  await h.db.prisma.discordRoleMapping.create({ data: { guildId: 'g1', discordRoleId: 'r-mod', roleName: 'MODERATOR' } });
});
afterAll(() => h.close());

async function loginAs(id: string) {
  h.user.current = { id, username: id };
  return h.login();
}

describe('routes /access', () => {
  it('refuse la liste à un Modérateur (403)', async () => {
    const { cookies } = await loginAs('dmod');
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/access', headers: { cookie: cookies } });
    expect(res.statusCode).toBe(403);
  });

  it('refuse à un Modérateur de donner un accès, sans rien écrire', async () => {
    const { cookies, csrf } = await loginAs('dmod');
    const res = await h.app.inject({
      method: 'PUT',
      url: '/api/v1/access/users/target',
      headers: { cookie: cookies, origin: PUBLIC_URL, 'x-csrf-token': csrf },
      payload: { role: 'READER' },
    });
    expect(res.statusCode).toBe(403);
    expect(await h.db.prisma.dashboardAccess.count()).toBe(0);
  });

  it('un Administrateur peut donner puis retirer un accès inférieur', async () => {
    const { cookies, csrf } = await loginAs('dadmin');
    const headers = { cookie: cookies, origin: PUBLIC_URL, 'x-csrf-token': csrf };
    const put = await h.app.inject({ method: 'PUT', url: '/api/v1/access/users/target', headers, payload: { role: 'MOD_LEAD' } });
    expect(put.statusCode).toBe(204);
    const list = await h.app.inject({ method: 'GET', url: '/api/v1/access', headers: { cookie: cookies } });
    expect(list.json<{ entries: { userId: string }[] }>().entries.map((e) => e.userId)).toContain('target');
    const del = await h.app.inject({ method: 'DELETE', url: '/api/v1/access/users/target', headers });
    expect(del.statusCode).toBe(204);
  });

  it('refuse un rôle inconnu avec 400', async () => {
    const { cookies, csrf } = await loginAs('dadmin');
    const res = await h.app.inject({
      method: 'PUT',
      url: '/api/v1/access/users/target',
      headers: { cookie: cookies, origin: PUBLIC_URL, 'x-csrf-token': csrf },
      payload: { role: 'GOD' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('refuse à un Administrateur de créer un Super Administrateur (403)', async () => {
    const { cookies, csrf } = await loginAs('dadmin');
    const res = await h.app.inject({
      method: 'PUT',
      url: '/api/v1/access/users/target',
      headers: { cookie: cookies, origin: PUBLIC_URL, 'x-csrf-token': csrf },
      payload: { role: 'SUPER_ADMIN' },
    });
    expect(res.statusCode).toBe(403);
  });
});
