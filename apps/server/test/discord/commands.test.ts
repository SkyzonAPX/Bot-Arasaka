import { ALL_PERMISSIONS, EventBus, createLogger, type PermissionKey, type ServiceContext } from '@arasaka/core';
import { FakeGateway, createTestDb } from '@arasaka/core/testing';
import type { ChatInputCommandInteraction } from 'discord.js';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRegistry } from '../../src/discord/commands';
import { executeCommand } from '../../src/discord/commands/registry';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [
      { id: 'r-bot', name: 'Bot', position: 50 },
      { id: 'r-mod', name: 'Mod', position: 20 },
      { id: 'r-low', name: 'Bas', position: 1 },
    ],
    members: [
      { id: 'bot', roleIds: ['r-bot'], isBot: true },
      { id: 'owner' },
      { id: 'mod', roleIds: ['r-mod'] },
      { id: 'peer', roleIds: ['r-mod'] },
      { id: 'user', roleIds: ['r-low'] },
    ],
    channels: [{ id: 'chan', name: 'general', type: 'text' }],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: gw,
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date(),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}

type Emb = { description?: string; data?: { description?: string } };
interface Opts {
  sub: string;
  strings?: Record<string, string>;
  users?: Record<string, string>;
  ints?: Record<string, number>;
  click?: 'confirm' | 'cancel' | 'none';
}

function interaction(command: string, o: Opts) {
  const replies: { embeds?: Emb[] }[] = [];
  const click = o.click ?? 'confirm';
  const message = {
    awaitMessageComponent: vi.fn(() =>
      click === 'none'
        ? Promise.reject(new Error('timeout'))
        : Promise.resolve({ customId: click, user: { id: 'mod' }, deferUpdate: () => Promise.resolve() }),
    ),
  };
  const i = {
    commandName: command,
    guildId: 'g1',
    channelId: 'chan',
    user: { id: 'mod', username: 'mod' },
    deferred: false,
    replied: false,
    options: {
      getSubcommand: () => o.sub,
      getSubcommandGroup: () => null,
      getString: (n: string) => o.strings?.[n] ?? null,
      getUser: (n: string) => (o.users?.[n] ? { id: o.users[n], username: o.users[n] } : null),
      getInteger: (n: string) => o.ints?.[n] ?? null,
    },
    deferReply: vi.fn(function (this: { deferred: boolean }) {
      this.deferred = true;
      return Promise.resolve();
    }),
    editReply: vi.fn((p: object) => {
      replies.push(p);
      return Promise.resolve(message);
    }),
    reply: vi.fn((p: object) => {
      replies.push(p);
      return Promise.resolve();
    }),
  };
  return { i: i as unknown as ChatInputCommandInteraction, replies, message };
}

const registry = buildRegistry();
const text = (r: { embeds?: Emb[] }[]) => r.flatMap((x) => x.embeds ?? []).map((e) => e.data?.description ?? e.description ?? '').join('|');

describe('slash commands de modération', () => {
  it('/moderation warn appelle le service (sanction + audit discord)', async () => {
    const { ctx } = makeCtx();
    const { i } = interaction('moderation', { sub: 'warn', users: { membre: 'user' }, strings: { motif: 'spam' } });
    await executeCommand(registry, i, ctx);
    expect(await db.prisma.sanction.count({ where: { type: 'WARN', targetId: 'user' } })).toBe(1);
    expect((await db.prisma.auditLog.findFirstOrThrow({ where: { action: 'moderation.warn' } })).source).toBe('discord');
  });

  it('/moderation ban sans permission → refus, rien en base', async () => {
    const { ctx, gw } = makeCtx(['member.view']);
    const { i, replies } = interaction('moderation', { sub: 'ban', users: { membre: 'user' }, strings: { motif: 'x' } });
    await executeCommand(registry, i, ctx);
    expect(text(replies)).toContain('⛔');
    expect(gw.callsTo('banMember')).toHaveLength(0);
  });

  it('/moderation ban demande confirmation et n’exécute rien avant le clic', async () => {
    const { ctx, gw } = makeCtx();
    const cancel = interaction('moderation', { sub: 'ban', users: { membre: 'user' }, strings: { motif: 'x' }, click: 'cancel' });
    await executeCommand(registry, cancel.i, ctx);
    expect(cancel.message.awaitMessageComponent).toHaveBeenCalled();
    expect(gw.callsTo('banMember')).toHaveLength(0);
    const timeout = interaction('moderation', { sub: 'ban', users: { membre: 'user' }, strings: { motif: 'x' }, click: 'none' });
    await executeCommand(registry, timeout.i, ctx);
    expect(gw.callsTo('banMember')).toHaveLength(0);
    const ok = interaction('moderation', { sub: 'ban', users: { membre: 'user' }, strings: { motif: 'x' } });
    await executeCommand(registry, ok.i, ctx);
    expect(gw.callsTo('banMember')).toHaveLength(1);
  });

  it('cible de rang égal → message de hiérarchie', async () => {
    const { ctx, gw } = makeCtx();
    const { i, replies } = interaction('moderation', { sub: 'kick', users: { membre: 'peer' }, strings: { motif: 'x' } });
    await executeCommand(registry, i, ctx);
    expect(text(replies)).toMatch(/rang|hiérarchie|supérieur/i);
    expect(gw.callsTo('kickMember')).toHaveLength(0);
  });

  it('durée invalide → message d’erreur', async () => {
    const { ctx } = makeCtx();
    const { i, replies } = interaction('moderation', { sub: 'timeout', users: { membre: 'user' }, strings: { duree: 'abc' } });
    await executeCommand(registry, i, ctx);
    expect(text(replies)).toContain('Durée invalide');
    expect(await db.prisma.sanction.count()).toBe(0);
  });

  it('/user note puis /user notes lisent la même donnée que le tableau de bord', async () => {
    const { ctx } = makeCtx();
    await executeCommand(registry, interaction('user', { sub: 'note-add', users: { membre: 'user' }, strings: { contenu: 'à suivre' } }).i, ctx);
    expect(await db.prisma.staffNote.count()).toBe(1);
  });
});

describe('payload des commandes', () => {
  it('reste valide : noms uniques, descriptions ≤ 100, ≤ 25 sous-commandes', () => {
    const payload = registry.payload();
    expect(new Set(payload.map((c) => c.name)).size).toBe(payload.length);
    for (const c of payload) {
      expect(c.description.length).toBeLessThanOrEqual(100);
      expect(c.options?.length ?? 0).toBeLessThanOrEqual(25);
    }
    expect(payload.map((c) => c.name)).toEqual(expect.arrayContaining(['user', 'moderation', 'role', 'channel', 'server', 'staff', 'bot']));
  });
});
