import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as messages from '../../src/services/messages';
import { JobRegistry, runDueJobs } from '../../src/services/scheduler';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
const clock = { now: new Date('2026-03-01T12:00:00Z') };
beforeEach(async () => {
  await db.reset();
  clock.now = new Date('2026-03-01T12:00:00Z');
});

const actor: Actor = { source: 'dashboard', discordUserId: 'admin' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'owner', botId: 'bot',
    roles: [{ id: 'r-bot', name: 'Bot', position: 50 }],
    members: [{ id: 'owner' }, { id: 'bot', roleIds: ['r-bot'], isBot: true }, { id: 'admin' }, { id: 'x', username: '@everyone pirate' }],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [],
    now: () => new Date(clock.now), grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}
const registry = () => { const r = new JobRegistry(); messages.registerMessageJobs(r); return r; };
const ch = () => makeCtx().gw.listChannels().then((c) => c[0]?.id ?? 'c1');

describe('validateEmbed', () => {
  it('refuse plus de 6000 caractères au total', () => {
    const fields = Array.from({ length: 7 }, (_, i) => ({ name: `n${i}`, value: 'x'.repeat(1000) }));
    expect(() => messages.validateEmbed({ description: 'd'.repeat(0) + 'y', fields })).toThrow(ValidationError);
  });
  it('refuse les URL non https (javascript:, http:, data:)', () => {
    for (const url of ['javascript:alert(1)', 'http://a.fr/x.png', 'data:text/html,x']) {
      expect(() => messages.validateEmbed({ title: 't', image: { url } })).toThrow(ValidationError);
    }
    expect(messages.validateEmbed({ title: 't', image: { url: 'https://a.fr/x.png' } }).image?.url).toBe('https://a.fr/x.png');
  });
  it('applique les limites unitaires et refuse un embed vide', () => {
    expect(() => messages.validateEmbed({ title: 'x'.repeat(257) })).toThrow(ValidationError);
    expect(() => messages.validateEmbed({ description: 'x'.repeat(4097) })).toThrow(ValidationError);
    expect(() => messages.validateEmbed({ title: 't', fields: Array.from({ length: 26 }, () => ({ name: 'a', value: 'b' })) })).toThrow(ValidationError);
    expect(() => messages.validateEmbed({})).toThrow(ValidationError);
    expect(() => messages.validateEmbed({ title: 't', color: -1 })).toThrow(ValidationError);
  });
});

describe('variables', () => {
  it('neutralise @everyone dans les valeurs utilisateur', () => {
    const out = messages.renderVariables('Salut {username} sur {server}', { userId: '1', username: '@everyone pirate', server: '@here', memberCount: 3 });
    expect(out).not.toMatch(/@everyone/);
    expect(out).not.toMatch(/@here/);
    expect(messages.renderVariables('{user} {memberCount}', { userId: '9', username: 'a', server: 's', memberCount: 4 })).toBe('<@9> 4');
  });
  it('le message de bienvenue ne notifie que le nouvel arrivant', async () => {
    const { ctx, gw } = makeCtx();
    await db.prisma.guildConfig.create({ data: { guildId: 'g1', config: { messages: { welcome: { enabled: true, channelId: '123456', message: '{user} / {username}', asEmbed: false } } } } });
    await messages.sendWelcome(ctx, { id: 'x', username: '@everyone pirate' });
    const sent = gw.messages.at(-1)!;
    expect(sent.payload.allowMentions).toEqual({ users: ['x'] });
    expect(sent.payload.content).not.toMatch(/@everyone/);
  });
});

describe('envoi et édition', () => {
  it('exige messages.manage', async () => {
    const { ctx } = makeCtx(['log.read']);
    await expect(messages.sendEmbed(ctx, actor, { channelId: await ch(), content: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
  });
  it('édite un message du bot, refuse celui d’un autre', async () => {
    const { ctx, gw } = makeCtx();
    const channelId = await ch();
    const { messageId } = await messages.sendEmbed(ctx, actor, { channelId, content: 'v1' });
    await messages.editBotMessage(ctx, actor, { channelId, messageId, content: 'v2' });
    expect(gw.messages.find((m) => m.id === messageId)?.payload.content).toBe('v2');
    gw.foreignMessages.set('foreign-1', 'x');
    await expect(messages.editBotMessage(ctx, actor, { channelId, messageId: 'foreign-1', content: 'pwn' })).rejects.toBeInstanceOf(ValidationError);
    expect(gw.callsTo('editMessage')).toHaveLength(1);
  });
});

describe('annonces programmées', () => {
  it('part à l’échéance, une seule fois', async () => {
    const { ctx, gw } = makeCtx();
    const channelId = await ch();
    await messages.scheduleMessage(ctx, actor, { channelId, content: 'Annonce', runAt: new Date('2026-03-01T13:00:00Z') });
    expect(await runDueJobs(ctx, registry())).toBe(0);
    clock.now = new Date('2026-03-01T13:00:01Z');
    await runDueJobs(ctx, registry());
    await runDueJobs(ctx, registry());
    expect(gw.callsTo('sendMessage')).toHaveLength(1);
  });
  it('une annonce échue pendant l’arrêt part au démarrage, une seule fois', async () => {
    const { ctx, gw } = makeCtx();
    await messages.scheduleMessage(ctx, actor, { channelId: await ch(), content: 'Rattrapage', runAt: new Date('2026-03-01T13:00:00Z') });
    clock.now = new Date('2026-03-03T09:00:00Z');
    await Promise.all([runDueJobs(ctx, registry()), runDueJobs(ctx, registry())]);
    await runDueJobs(ctx, registry());
    expect(gw.callsTo('sendMessage')).toHaveLength(1);
  });
  it('une annonce désactivée ne part pas ; réactivée, elle part', async () => {
    const { ctx, gw } = makeCtx();
    const row = await messages.scheduleMessage(ctx, actor, { channelId: await ch(), content: 'x', runAt: new Date('2026-03-01T13:00:00Z') });
    await messages.setScheduledEnabled(ctx, actor, row.id, false);
    clock.now = new Date('2026-03-01T14:00:00Z');
    await runDueJobs(ctx, registry());
    expect(gw.callsTo('sendMessage')).toHaveLength(0);
    await messages.setScheduledEnabled(ctx, actor, row.id, true);
    await runDueJobs(ctx, registry());
    expect(gw.callsTo('sendMessage')).toHaveLength(1);
  });
  it('modifier la date reprogramme ; supprimer annule ; date passée refusée', async () => {
    const { ctx, gw } = makeCtx();
    const channelId = await ch();
    await expect(messages.scheduleMessage(ctx, actor, { channelId, content: 'x', runAt: new Date('2026-03-01T11:00:00Z') })).rejects.toBeInstanceOf(ValidationError);
    const row = await messages.scheduleMessage(ctx, actor, { channelId, content: 'x', runAt: new Date('2026-03-01T13:00:00Z') });
    await messages.updateScheduledMessage(ctx, actor, row.id, { runAt: new Date('2026-03-01T18:00:00Z') });
    clock.now = new Date('2026-03-01T14:00:00Z');
    await runDueJobs(ctx, registry());
    expect(gw.callsTo('sendMessage')).toHaveLength(0);
    await messages.deleteScheduled(ctx, actor, row.id);
    clock.now = new Date('2026-03-01T19:00:00Z');
    await runDueJobs(ctx, registry());
    expect(gw.callsTo('sendMessage')).toHaveLength(0);
  });
});

describe('réarmement des tâches', () => {
  it('une clé de dédoublonnage déjà terminée est réarmée', async () => {
    const { ctx } = makeCtx();
    const { schedule } = await import('../../src/services/scheduler');
    await schedule(ctx, { type: 'message.send', runAt: new Date('2026-03-01T13:00:00Z'), payload: { id: 'x' }, dedupeKey: 'k1' });
    await db.prisma.scheduledJob.updateMany({ where: { dedupeKey: 'k1' }, data: { status: 'done' } });
    await schedule(ctx, { type: 'message.send', runAt: new Date('2026-03-02T13:00:00Z'), payload: { id: 'x' }, dedupeKey: 'k1' });
    const job = await db.prisma.scheduledJob.findFirstOrThrow({ where: { dedupeKey: 'k1' } });
    expect(job.status).toBe('pending');
    expect(job.runAt.toISOString()).toBe('2026-03-02T13:00:00.000Z');
  });
});
