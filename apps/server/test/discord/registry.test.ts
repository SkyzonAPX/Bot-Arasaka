import { EventBus, createLogger, type PermissionKey, type ServiceContext } from '@arasaka/core';
import { FakeGateway } from '@arasaka/core/testing';
import type { ChatInputCommandInteraction } from 'discord.js';
import { SlashCommandBuilder } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { CommandRegistry, defineCommand, executeCommand } from '../../src/discord/commands/registry';
import { botCommand } from '../../src/discord/commands/bot';

function makeCtx(grants: PermissionKey[]): ServiceContext {
  const ctx = {
    prisma: { auditLog: { create: vi.fn().mockResolvedValue({}) } },
    gateway: new FakeGateway({ ownerId: 'o', botId: 'b' }),
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date(),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return ctx as unknown as ServiceContext;
}

function fakeInteraction(options: { name: string; sub?: string; guildId?: string }) {
  const replies: { content?: string; embeds?: unknown[]; ephemeral?: boolean }[] = [];
  const interaction = {
    commandName: options.name,
    guildId: options.guildId ?? 'g1',
    user: { id: 'u1' },
    deferred: false,
    replied: false,
    options: {
      getSubcommand: () => options.sub ?? 'run',
      getSubcommandGroup: () => null,
    },
    deferReply: vi.fn(function (this: { deferred: boolean }) {
      this.deferred = true;
      return Promise.resolve();
    }),
    editReply: vi.fn((payload: object) => {
      replies.push(payload);
      return Promise.resolve();
    }),
    reply: vi.fn((payload: object) => {
      replies.push(payload);
      return Promise.resolve();
    }),
  };
  return { interaction: interaction as unknown as ChatInputCommandInteraction, replies };
}

describe('registry', () => {
  it('produit un payload Discord valide pour toutes les commandes', () => {
    const registry = new CommandRegistry();
    registry.register(botCommand);
    const payload = registry.payload();
    expect(payload.length).toBeGreaterThan(0);
    const names = new Set<string>();
    for (const cmd of payload) {
      expect(cmd.name).toMatch(/^[\w-]{1,32}$/u);
      expect(cmd.name).toBe(cmd.name.toLowerCase());
      expect(cmd.description.length).toBeGreaterThan(0);
      expect(cmd.description.length).toBeLessThanOrEqual(100);
      expect(names.has(cmd.name)).toBe(false);
      names.add(cmd.name);
      expect(cmd.options?.length ?? 0).toBeLessThanOrEqual(25);
    }
  });

  it('refuse d’enregistrer deux commandes de même nom', () => {
    const registry = new CommandRegistry();
    registry.register(botCommand);
    expect(() => registry.register(botCommand)).toThrow(/déjà enregistrée/);
  });
});

describe('executeCommand', () => {
  const run = vi.fn(() => Promise.resolve());
  const cmd = defineCommand({
    data: new SlashCommandBuilder().setName('probe').setDescription('Commande de test').addSubcommand((s) => s.setName('run').setDescription('Exécute')),
    permission: { run: 'member.ban' },
    run,
  });

  function registryWith() {
    const r = new CommandRegistry();
    r.register(cmd);
    return r;
  }

  it('refuse sans la permission, répond en éphémère et n’exécute rien', async () => {
    run.mockClear();
    const { interaction, replies } = fakeInteraction({ name: 'probe' });
    await executeCommand(registryWith(), interaction, makeCtx(['member.view']));
    expect(run).not.toHaveBeenCalled();
    expect(replies).toHaveLength(1);
    expect(JSON.stringify(replies[0])).toMatch(/Permission/i);
  });

  it('exécute la commande avec la permission', async () => {
    run.mockClear();
    const { interaction } = fakeInteraction({ name: 'probe' });
    await executeCommand(registryWith(), interaction, makeCtx(['member.ban']));
    expect(run).toHaveBeenCalledOnce();
  });

  it('refuse une commande utilisée hors du serveur configuré', async () => {
    run.mockClear();
    const { interaction } = fakeInteraction({ name: 'probe', guildId: 'autre' });
    await executeCommand(registryWith(), interaction, makeCtx(['member.ban']));
    expect(run).not.toHaveBeenCalled();
  });

  it('transforme une erreur inattendue en message générique sans détail', async () => {
    const boom = defineCommand({
      data: new SlashCommandBuilder().setName('boom').setDescription('Plante'),
      permission: null,
      run: () => Promise.reject(new Error('détail interne sensible')),
    });
    const r = new CommandRegistry();
    r.register(boom);
    const { interaction, replies } = fakeInteraction({ name: 'boom' });
    await executeCommand(r, interaction, makeCtx(['member.view']));
    expect(JSON.stringify(replies)).not.toContain('détail interne sensible');
    expect(replies.length).toBe(1);
  });

  it('une commande sans permission requise exige tout de même un accès staff', async () => {
    const open = defineCommand({
      data: new SlashCommandBuilder().setName('open').setDescription('Ouverte au staff'),
      permission: null,
      run,
    });
    const r = new CommandRegistry();
    r.register(open);
    run.mockClear();
    const { interaction } = fakeInteraction({ name: 'open' });
    await executeCommand(r, interaction, makeCtx([]));
    expect(run).not.toHaveBeenCalled();
  });
});
