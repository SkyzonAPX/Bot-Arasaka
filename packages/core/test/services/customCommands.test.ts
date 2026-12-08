import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import { runScript } from '../../src/services/commandSandbox';
import { deleteCustomCommand, executeCustomCommand, listCustomCommands, saveCustomCommand, setCustomCommandEnabled } from '../../src/services/customCommands';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());
const admin: Actor = { source: 'dashboard', discordUserId: 'boss' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'owner', botId: 'bot', guildId: '99999',
    roles: [
      { id: '10001', name: 'Bot', position: 50 },
      { id: '10004', name: 'Membre', position: 1 },
      { id: '10006', name: 'VIP', position: 3 },
      { id: '10007', name: 'Admin', position: 10, permissions: ['Administrator'] },
    ],
    members: [{ id: 'owner' }, { id: 'bot', roleIds: ['10001'], isBot: true }, { id: '30001', username: 'alice' }, { id: '30002', username: 'bob', roleIds: ['10006'] }],
    channels: [{ id: '20002', name: 'general', type: 'text' }],
  });
  const ctx: ServiceContext = { prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: ['boss'], now: () => new Date('2026-03-01T12:00:00Z'), grantsFor: () => Promise.resolve(new Set(grants)) };
  return { ctx, gw };
}

const actionsBody = (over: object = {}) => ({
  name: 'salut', description: 'Dit bonjour', kind: 'actions',
  actions: [{ type: 'reply', content: 'Bonjour {user} sur {server} !' }], ...over,
});
const scriptBody = (script: string, over: object = {}) => ({ name: 'js', description: 'Script', kind: 'script', script, ...over });

describe('commandes personnalisées : administration', () => {
  it('crée, liste, désactive et supprime en journalisant', async () => {
    const { ctx } = makeCtx();
    const c = await saveCustomCommand(ctx, admin, null, actionsBody());
    expect((await listCustomCommands(ctx, admin)).map((x) => x.name)).toEqual(['salut']);
    expect((await setCustomCommandEnabled(ctx, admin, c.id, false)).enabled).toBe(false);
    await deleteCustomCommand(ctx, admin, c.id);
    expect(await db.prisma.customCommand.count()).toBe(0);
    expect(await db.prisma.auditLog.count({ where: { action: { startsWith: 'customcommand.' } } })).toBe(3);
  });

  it('refuse un nom réservé, un doublon, des options mal ordonnées et des rôles dangereux', async () => {
    const { ctx } = makeCtx();
    await expect(saveCustomCommand(ctx, admin, null, actionsBody({ name: 'user' }))).rejects.toBeInstanceOf(ValidationError);
    await saveCustomCommand(ctx, admin, null, actionsBody());
    await expect(saveCustomCommand(ctx, admin, null, actionsBody())).rejects.toBeInstanceOf(ValidationError);
    await expect(saveCustomCommand(ctx, admin, null, actionsBody({ name: 'x', options: [{ name: 'a', description: 'd', type: 'string', required: false }, { name: 'b', description: 'd', type: 'string', required: true }] }))).rejects.toBeInstanceOf(ValidationError);
    await expect(saveCustomCommand(ctx, admin, null, actionsBody({ name: 'r', actions: [{ type: 'add_role', roleId: '10007' }] }))).rejects.toBeInstanceOf(ValidationError);
    await expect(saveCustomCommand(ctx, admin, null, actionsBody({ name: 'r2', actions: [{ type: 'send_message', channelId: '99999999', content: 'x' }] }))).rejects.toBeInstanceOf(ValidationError);
  });

  it('réserve les scripts à command.script (création, modification, lecture du code)', async () => {
    const { ctx: full } = makeCtx();
    const saved = await saveCustomCommand(full, admin, null, scriptBody('return "ok"'));
    const { ctx: manager } = makeCtx(['command.manage']);
    await expect(saveCustomCommand(manager, admin, null, scriptBody('return 1', { name: 'autre' }))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveCustomCommand(manager, admin, saved.id, actionsBody({ name: 'js' }))).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listCustomCommands(manager, admin))[0]?.script).toBe('');
    expect((await listCustomCommands(full, admin))[0]?.script).toBe('return "ok"');
    const { ctx: nobody } = makeCtx([]);
    await expect(listCustomCommands(nobody, admin)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('commandes personnalisées : exécution', () => {
  it('exécute les actions : réponse à variables, message, rôle', async () => {
    const { ctx, gw } = makeCtx();
    await saveCustomCommand(ctx, admin, null, actionsBody({
      options: [{ name: 'cible', description: 'qui', type: 'user', required: false }],
      actions: [
        { type: 'reply', content: 'Salut {user} / {opt.cible} sur {server}' },
        { type: 'send_message', channelId: '20002', content: '{username} a salué' },
        { type: 'add_role', roleId: '10006' },
      ],
    }));
    const res = await executeCustomCommand(ctx, { name: 'salut', userId: '30001', channelId: '20002', options: { cible: '30002' } });
    expect(res.content).toBe('Salut <@30001> / <@30002> sur ' + (await gw.getGuild()).name);
    expect(gw.messages[0]?.payload.content).toBe('alice a salué');
    expect((await gw.getMember('30001'))?.roleIds).toContain('10006');
    expect((await db.prisma.customCommand.findFirstOrThrow()).useCount).toBe(1);
  });

  it('respecte les rôles autorisés et le délai de réutilisation', async () => {
    const { ctx } = makeCtx();
    await saveCustomCommand(ctx, admin, null, actionsBody({ allowedRoleIds: ['10006'], cooldownSeconds: 60 }));
    await expect(executeCustomCommand(ctx, { name: 'salut', userId: '30001', channelId: null, options: {} })).rejects.toBeInstanceOf(ForbiddenError);
    await executeCustomCommand(ctx, { name: 'salut', userId: '30002', channelId: null, options: {} });
    await expect(executeCustomCommand(ctx, { name: 'salut', userId: '30002', channelId: null, options: {} })).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse une commande désactivée', async () => {
    const { ctx } = makeCtx();
    await saveCustomCommand(ctx, admin, null, actionsBody({ enabled: false }));
    await expect(executeCustomCommand(ctx, { name: 'salut', userId: '30001', channelId: null, options: {} })).rejects.toThrow();
  });

  it('exécute un script avec l’API (options, réponse, rôle) et mémorise ses erreurs', async () => {
    const { ctx, gw } = makeCtx();
    await saveCustomCommand(ctx, admin, null, scriptBody(
      'const n = Number(ctx.options.n); await addRole("10006"); await reply(`Bonjour ${ctx.user.displayName}, ${n * 2}`);',
      { options: [{ name: 'n', description: 'nombre', type: 'integer', required: true }] },
    ));
    const res = await executeCustomCommand(ctx, { name: 'js', userId: '30001', channelId: null, options: { n: 21 } });
    expect(res.content).toBe('Bonjour alice, 42');
    expect((await gw.getMember('30001'))?.roleIds).toContain('10006');

    await saveCustomCommand(ctx, admin, (await db.prisma.customCommand.findFirstOrThrow()).id, scriptBody('throw new Error("boom")'));
    await expect(executeCustomCommand(ctx, { name: 'js', userId: '30001', channelId: null, options: {} })).rejects.toBeInstanceOf(ValidationError);
    expect((await db.prisma.customCommand.findFirstOrThrow()).lastError).toBe('boom');
  });

  it('un script ne peut pas attribuer un rôle dangereux', async () => {
    const { ctx } = makeCtx();
    await saveCustomCommand(ctx, admin, null, scriptBody('await addRole("10007")'));
    await expect(executeCustomCommand(ctx, { name: 'js', userId: '30001', channelId: null, options: {} })).rejects.toBeInstanceOf(ValidationError);
    expect((await db.prisma.customCommand.findFirstOrThrow()).lastError).toMatch(/dangereuses/);
  });
});

describe('bac à sable des scripts', () => {
  const noHost = () => Promise.resolve(undefined);
  const data = { user: { id: '1' }, options: {}, guild: {}, channelId: null };
  const run = (code: string, host = noHost) => runScript({ code, data }, host, { cpuMs: 500, totalMs: 1500, maxCalls: 3, maxMemoryMb: 64 });

  it('renvoie la valeur texte', async () => expect(await run('return "salut"')).toBe('salut'));
  it('n’expose ni process, ni require, ni fetch', async () => {
    expect(await run('return [typeof process, typeof require, typeof fetch, typeof module, typeof globalThis.__host].join(",")')).toBe('undefined,undefined,undefined,undefined,undefined');
  });
  it('ne s’échappe pas via les constructeurs', async () => {
    expect(await run('try { return typeof this.constructor.constructor("return process")() } catch (e) { return "bloqué" }')).toBe('bloqué');
    expect(await run('try { const f = (async()=>{}).constructor; return typeof f("return process")() } catch (e) { return "bloqué" }')).toBe('bloqué');
  });
  it('interrompt une boucle infinie', async () => {
    await expect(run('while (true) {}')).rejects.toThrow();
  });
  it('interrompt une attente infinie', async () => {
    await expect(run('await new Promise(() => {})')).rejects.toThrow(/dépassé/);
  });
  it('limite le nombre d’appels', async () => {
    await expect(run('for (let i = 0; i < 5; i++) await reply("x")')).rejects.toThrow(/Trop d’appels/);
  });
  it('refuse eval et new Function', async () => {
    await expect(run('return eval("1+1")')).rejects.toThrow();
  });
});
