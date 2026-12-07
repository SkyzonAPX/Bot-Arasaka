import { DEFAULT_ROLES, EventBus, createLogger, type PermissionKey, type ServiceContext } from '@arasaka/core';
import { FakeGateway, createTestDb } from '@arasaka/core/testing';
import type { ChatInputCommandInteraction } from 'discord.js';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRegistry } from '../../src/discord/commands';
import { executeCommand } from '../../src/discord/commands/registry';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

function makeCtx(grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD) {
  const gw = new FakeGateway({
    ownerId: 'owner', botId: 'bot',
    roles: [{ id: 'r-bot', name: 'Bot', position: 50 }, { id: 'r-mod', name: 'Mod', position: 20 }, { id: 'r-low', name: 'Bas', position: 1 }],
    members: [{ id: 'bot', roleIds: ['r-bot'], isBot: true }, { id: 'owner' }, { id: 'mod', roleIds: ['r-mod'] }, { id: 'user', roleIds: ['r-low'] }],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [],
    now: () => new Date('2026-06-10T12:00:00Z'), grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return ctx;
}

type Emb = { description?: string; data?: { description?: string } };
type Reply = { embeds?: Emb[]; files?: { name: string }[]; components?: unknown[] };
function interaction(command: string, sub: string, o: { strings?: Record<string, string>; users?: Record<string, string>; clicks?: string[] } = {}) {
  const replies: Reply[] = [];
  const clicks = [...(o.clicks ?? [])];
  const message = {
    awaitMessageComponent: vi.fn(() => {
      const next = clicks.shift();
      return next ? Promise.resolve({ customId: next, user: { id: 'mod' }, deferUpdate: () => Promise.resolve() }) : Promise.reject(new Error('timeout'));
    }),
  };
  const i = {
    commandName: command, guildId: 'g1', id: 'interaction-42', user: { id: 'mod', username: 'mod' }, deferred: false, replied: false,
    options: {
      getSubcommand: () => sub, getSubcommandGroup: () => null,
      getString: (n: string) => o.strings?.[n] ?? null,
      getUser: (n: string) => (o.users?.[n] ? { id: o.users[n], username: o.users[n] } : null),
      getInteger: () => null,
    },
    deferReply: vi.fn(function (this: { deferred: boolean }) { this.deferred = true; return Promise.resolve(); }),
    editReply: vi.fn((p: Reply) => { replies.push(p); return Promise.resolve(message); }),
    reply: vi.fn((p: Reply) => { replies.push(p); return Promise.resolve(); }),
  };
  return { i: i as unknown as ChatInputCommandInteraction, replies };
}
const registry = buildRegistry();
const text = (r: Reply[]) => r.flatMap((x) => x.embeds ?? []).map((e) => e.data?.description ?? e.description ?? '').join('|');

describe('commandes /user, /audit, /staff', () => {
  it('refuse sans permission avec un message clair, rien en base', async () => {
    const ctx = makeCtx(DEFAULT_ROLES.READER);
    const { i, replies } = interaction('user', 'note-add', { users: { membre: 'user' }, strings: { contenu: 'x' } });
    await executeCommand(registry, i, ctx);
    expect(text(replies)).toContain('⛔');
    expect(await db.prisma.staffNote.count()).toBe(0);
  });
  it('/user note-add crée la note et un audit source=discord avec commandId', async () => {
    const ctx = makeCtx();
    await executeCommand(registry, interaction('user', 'note-add', { users: { membre: 'user' }, strings: { contenu: 'à suivre' } }).i, ctx);
    expect(await db.prisma.staffNote.count()).toBe(1);
    const row = await db.prisma.auditLog.findFirstOrThrow({ where: { action: 'member.note.add' } });
    expect(row).toMatchObject({ source: 'discord', commandId: 'interaction-42', correlationId: 'interaction-42' });
  });
  it('/audit search renvoie la page 1 puis la 2 via le bouton Suivant', async () => {
    const ctx = makeCtx();
    for (let n = 0; n < 12; n++) await db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'mod', source: 'dashboard', action: 'moderation.warn', targetId: '123456', reason: `cible-${n}`, createdAt: new Date(2026, 5, 1, 0, n) } });
    const { i, replies } = interaction('audit', 'search', { strings: { texte: 'moderation.warn' }, clicks: ['next'] });
    await executeCommand(registry, i, ctx);
    expect(replies.filter((r) => r.embeds?.length).length).toBeGreaterThanOrEqual(2);
    expect(replies[0]?.components?.length).toBe(1); // boutons présents car une page suivante existe
    expect(text([replies[1] ?? {}])).toContain('WARN');
  });
  it('/user timeline n’affiche pas les notes sans member.note', async () => {
    const grants = new Set(DEFAULT_ROLES.MODERATOR);
    grants.delete('member.note');
    const ctx = makeCtx(grants);
    await db.prisma.staffNote.create({ data: { guildId: 'g1', targetId: 'user', authorId: 'mod', content: 'secret' } });
    await db.prisma.messageEvent.create({ data: { guildId: 'g1', userId: 'user', channelId: 'c', messageId: 'm', kind: 'create', at: new Date('2026-06-09T00:00:00Z') } });
    const { i, replies } = interaction('user', 'timeline', { users: { membre: 'user' } });
    await executeCommand(registry, i, ctx);
    const out = text(replies);
    expect(out).toContain('Message envoyé');
    expect(out).not.toContain('Note du staff');
    expect(out).not.toContain('secret');
  });
  it('/audit export fournit un fichier joint pour audit.export seulement', async () => {
    await db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'mod', source: 'dashboard', action: 'moderation.warn' } });
    const ok = interaction('audit', 'export');
    await executeCommand(registry, ok.i, makeCtx());
    expect(ok.replies[0]?.files?.[0]?.name).toMatch(/^audit-.*\.csv$/);
    const denied = interaction('audit', 'export');
    await executeCommand(registry, denied.i, makeCtx(DEFAULT_ROLES.MODERATOR));
    expect(denied.replies[0]?.files).toBeUndefined();
    expect(text(denied.replies)).toContain('⛔');
  });
  it('/staff statistics et compare affichent l’avertissement de non-qualité', async () => {
    await db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'mod', source: 'dashboard', action: 'moderation.warn', createdAt: new Date('2026-06-10T08:00:00Z') } });
    const s = interaction('staff', 'statistics', { strings: { periode: 'month' } });
    await executeCommand(registry, s.i, makeCtx());
    expect(text(s.replies)).toContain('avertissements 1');
    const c = interaction('staff', 'compare', { users: { membre: 'mod', autre: 'other' } });
    await executeCommand(registry, c.i, makeCtx());
    expect(text(c.replies)).toContain('<@other>');
  });
  it('la liste des commandes respecte les limites Discord', () => {
    const payload = registry.payload();
    expect(payload.length).toBeLessThanOrEqual(100);
    for (const c of payload) expect(c.options?.length ?? 0).toBeLessThanOrEqual(25);
    const names = payload.find((c) => c.name === 'user')?.options?.map((o) => o.name) ?? [];
    for (const n of ['info', 'profile', 'activity', 'timeline', 'history', 'logs', 'analytics', 'roles', 'notes', 'note-add', 'note-remove', 'tags', 'tag-add', 'tag-remove', 'warnings', 'sanctions', 'messages-stats', 'voice-history']) expect(names).toContain(n);
  });
});
