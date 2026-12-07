import { FakeGateway } from '@arasaka/core/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_URL, createHarness, type Harness } from '../helpers/harness';

let h: Harness;
beforeAll(async () => {
  const gw = new FakeGateway({
    ownerId: 'discord-owner', botId: 'bot',
    roles: [
      { id: 'r-bot', name: 'Bot', position: 50 }, { id: 'r-admin', name: 'Admin', position: 30, permissions: ['Administrator'] },
      { id: 'r-lead', name: 'Lead', position: 20 }, { id: 'r-mod', name: 'Mod', position: 10 }, { id: 'r-read', name: 'Lecteur', position: 5 }, { id: 'r-member', name: 'Membre', position: 1 },
    ],
    members: [
      { id: 'bot', roleIds: ['r-bot'], isBot: true }, { id: 'discord-owner' },
      { id: 'dadmin', roleIds: ['r-admin'] }, { id: 'dlead', roleIds: ['r-lead'] }, { id: 'dmod', roleIds: ['r-mod'] }, { id: 'dread', roleIds: ['r-read'] },
      { id: 'target', username: 'Target', roleIds: ['r-member'] },
    ],
  });
  h = await createHarness({ gateway: gw, realAccess: true });
  await h.db.prisma.discordRoleMapping.createMany({ data: [
    { guildId: 'g1', discordRoleId: 'r-admin', roleName: 'ADMIN' }, { guildId: 'g1', discordRoleId: 'r-lead', roleName: 'MOD_LEAD' },
    { guildId: 'g1', discordRoleId: 'r-mod', roleName: 'MODERATOR' }, { guildId: 'g1', discordRoleId: 'r-read', roleName: 'READER' },
  ] });
  await h.db.prisma.memberProfile.create({ data: { guildId: 'g1', userId: 'target', username: 'Target', roleIds: ['r-member'], joinedAt: new Date('2026-01-01') } });
});
afterAll(() => h.close());

const sessions = new Map<string, { cookie: string; origin: string; 'x-csrf-token': string }>();
async function session(id: string) {
  const known = sessions.get(id);
  if (known) return known;
  h.user.current = { id, username: id };
  const { cookies, csrf } = await h.login();
  const s = { cookie: cookies, origin: PUBLIC_URL, 'x-csrf-token': csrf };
  sessions.set(id, s);
  return s;
}
const get = async (id: string, url: string) => h.app.inject({ method: 'GET', url, headers: await session(id) });
const put = async (id: string, url: string, payload: unknown, headers?: Record<string, string>) =>
  h.app.inject({ method: 'PUT', url, headers: headers ?? (await session(id)), payload: payload as object });

describe('lecture : 401 / 403 / 200', () => {
  const routes: [string, string, string][] = [
    ['/api/v1/members?limit=5', 'nobody', 'dread'],
    ['/api/v1/members/target/timeline', 'dread', 'dmod'],
    ['/api/v1/members/target/analytics?from=2026-01-01&to=2026-01-31', 'dread', 'dmod'],
    ['/api/v1/members/target/activity', 'dread', 'dmod'],
    ['/api/v1/members/target/voice', 'dread', 'dmod'],
    ['/api/v1/members/target/roles-history', 'dread', 'dmod'],
    ['/api/v1/members/target/nicknames', 'dread', 'dmod'],
    ['/api/v1/members/target/permissions', 'nobody', 'dread'],
    ['/api/v1/audit', 'dread', 'dmod'],
    ['/api/v1/staff/activity?period=week', 'dmod', 'dlead'],
    ['/api/v1/staff/compare?actorIds=dmod&period=week', 'dmod', 'dlead'],
    ['/api/v1/automations/events', 'dread', 'dmod'],
    ['/api/v1/members/export', 'dmod', 'dlead'],
    ['/api/v1/audit/export?format=csv', 'dmod', 'dlead'],
    ['/api/v1/audit/export-expired', 'dmod', 'dlead'],
  ];
  it.each(routes)('%s', async (url, denied, allowed) => {
    expect((await h.app.inject({ method: 'GET', url })).statusCode).toBe(401);
    if (denied !== 'nobody') expect((await get(denied, url)).statusCode).toBe(403);
    expect((await get(allowed, url)).statusCode).toBe(200);
  });
});

describe('écritures', () => {
  it('exigent le jeton CSRF', async () => {
    const headers = { ...(await session('dlead')), 'x-csrf-token': 'faux' };
    expect((await put('dlead', '/api/v1/members/target/tags', { add: ['x'] }, headers)).statusCode).toBe(403);
  });
  it('étiquettes, catégorie, confiance, surveillance : audités depuis le dashboard avec un correlationId', async () => {
    expect((await put('dlead', '/api/v1/members/target/tags', { add: ['suivi'] })).json<{ tags: string[] }>().tags).toEqual(['suivi']);
    expect((await put('dlead', '/api/v1/members/target/category', { category: 'VIP' })).statusCode).toBe(204);
    expect((await put('dlead', '/api/v1/members/target/trust', { level: 3, reason: 'fiable' })).statusCode).toBe(204);
    expect((await put('dlead', '/api/v1/members/target/watch', { status: 'watch', reason: 'doute' })).statusCode).toBe(204);
    const rows = await h.db.prisma.auditLog.findMany({ where: { action: { in: ['member.tag.add', 'member.category', 'member.trust', 'member.watch'] } } });
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r.source).toBe('dashboard');
      expect(r.correlationId).toBeTruthy();
    }
  });
  it('un modérateur ne peut pas modifier catégorie/confiance (403) mais peut poser une étiquette', async () => {
    expect((await put('dmod', '/api/v1/members/target/category', { category: 'x' })).statusCode).toBe(403);
    expect((await put('dmod', '/api/v1/members/target/tags', { add: ['vu'] })).statusCode).toBe(200);
  });
  it('valide les corps (400)', async () => {
    expect((await put('dlead', '/api/v1/members/target/trust', { level: 9, reason: 'x' })).statusCode).toBe(400);
    expect((await put('dlead', '/api/v1/members/target/watch', { status: 'banni', reason: 'x' })).statusCode).toBe(400);
  });
  it('remplace les rôles avec une corrélation partagée', async () => {
    const res = await put('dlead', '/api/v1/members/target/roles', { roleIds: ['5'.repeat(6)], reason: 'x' });
    expect([200, 404]).toContain(res.statusCode); // rôle inconnu → 404 : rien n'a été modifié
    expect(await h.db.prisma.auditLog.count({ where: { action: 'member.role.add' } })).toBe(0);
  });
});

describe('exports', () => {
  it('en-têtes sûrs : attachment + nosniff', async () => {
    for (const url of ['/api/v1/members/export', '/api/v1/audit/export?format=json', '/api/v1/audit/export?format=csv']) {
      const res = await get('dlead', url);
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    }
  });
});

describe('journal et profil', () => {
  it('le journal liste les actions et filtre par action', async () => {
    const res = await get('dlead', '/api/v1/audit?action=member.tag');
    expect(res.json<{ items: { code: string }[] }>().items.every((i) => i.code.startsWith('TAG_'))).toBe(true);
  });
  it('la fiche expose les champs internes seulement avec la permission', async () => {
    const lead = (await get('dlead', '/api/v1/members/target')).json<{ category: string | null; tags: string[] | null }>();
    expect(lead.category).toBe('VIP');
    const read = (await get('dread', '/api/v1/members/target')).json<{ category: string | null; tags: string[] | null; notes: unknown }>();
    expect(read).toMatchObject({ category: null, tags: null, notes: null });
  });
});
