import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as polls from '../../src/services/polls';
import * as panels from '../../src/services/rolePanels';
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
    roles: [
      { id: 'r-bot', name: 'Bot', position: 50 },
      { id: 'r-fun', name: 'Jeux', position: 5 },
      { id: 'r-news', name: 'Actus', position: 6 },
      { id: 'r-admin', name: 'Admin', position: 7, permissions: ['Administrator'] },
      { id: 'r-above', name: 'Dessus', position: 60 },
      { id: 'r-managed', name: 'Intégration', position: 4, managed: true },
      { id: 'r-staff', name: 'Staff', position: 40 },
      { id: 'r-low', name: 'Bas', position: 1 },
    ],
    members: [{ id: 'owner' }, { id: 'bot', roleIds: ['r-bot'], isBot: true }, { id: 'admin', roleIds: ['r-staff'] }, { id: 'u1' }, { id: 'u2' }],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [],
    now: () => new Date(clock.now), grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}
const CH = '123456';
const registry = () => { const r = new JobRegistry(); polls.registerPollJobs(r); return r; };

describe('panneaux de rôles', () => {
  it('refuse un rôle dangereux, au-dessus du bot, géré ou inconnu', async () => {
    const { ctx, gw } = makeCtx();
    for (const roleId of ['r-admin', 'r-above', 'r-managed', 'r-ghost']) {
      await expect(panels.createRolePanel(ctx, actor, { channelId: CH, mode: 'buttons', roles: [{ roleId, label: 'x' }] })).rejects.toBeInstanceOf(ValidationError);
    }
    expect(gw.callsTo('sendMessage')).toHaveLength(0);
    expect(await db.prisma.rolePanel.count()).toBe(0);
  });

  it('exige role.manage et crée boutons ou menu', async () => {
    await expect(panels.createRolePanel(makeCtx(['log.read']).ctx, actor, { channelId: CH, mode: 'buttons', roles: [{ roleId: 'r-fun', label: 'Jeux' }] })).rejects.toBeInstanceOf(ForbiddenError);
    const { ctx, gw } = makeCtx();
    await panels.createRolePanel(ctx, actor, { channelId: CH, mode: 'buttons', roles: [{ roleId: 'r-fun', label: 'Jeux' }, { roleId: 'r-news', label: '' }] });
    await panels.createRolePanel(ctx, actor, { channelId: CH, mode: 'menu', roles: [{ roleId: 'r-fun', label: 'Jeux' }] });
    expect(gw.callsTo('sendMessage')).toHaveLength(2);
  });

  it('un clic bascule le rôle ; un rôle supprimé donne un message clair', async () => {
    const { ctx, gw } = makeCtx();
    const panel = await panels.createRolePanel(ctx, actor, { channelId: CH, mode: 'buttons', roles: [{ roleId: 'r-fun', label: 'Jeux' }] });
    expect((await panels.toggleRole(ctx, 'u1', panel.id, 'r-fun')).added).toBe(true);
    expect((await gw.getMember('u1'))?.roleIds).toContain('r-fun');
    expect((await panels.toggleRole(ctx, 'u1', panel.id, 'r-fun')).added).toBe(false);
    gw.removeRoleFromGuild('r-fun');
    await expect(panels.toggleRole(ctx, 'u1', panel.id, 'r-fun')).rejects.toThrow(/n’existe plus/);
    await expect(panels.toggleRole(ctx, 'u1', panel.id, 'r-news')).rejects.toBeInstanceOf(ValidationError);
  });

  it('un rôle devenu dangereux depuis la création est refusé au clic', async () => {
    const { ctx, gw } = makeCtx();
    const panel = await panels.createRolePanel(ctx, actor, { channelId: CH, mode: 'buttons', roles: [{ roleId: 'r-fun', label: 'Jeux' }] });
    await gw.editRole('r-fun', { permissions: ['Administrator'] });
    await expect(panels.toggleRole(ctx, 'u1', panel.id, 'r-fun')).rejects.toBeInstanceOf(ValidationError);
    expect((await gw.getMember('u1'))?.roleIds).not.toContain('r-fun');
  });

  it('le menu applique exactement la sélection', async () => {
    const { ctx, gw } = makeCtx();
    const panel = await panels.createRolePanel(ctx, actor, { channelId: CH, mode: 'menu', roles: [{ roleId: 'r-fun', label: 'Jeux' }, { roleId: 'r-news', label: 'Actus' }] });
    await panels.setPanelSelection(ctx, 'u1', panel.id, ['r-fun', 'r-news']);
    await panels.setPanelSelection(ctx, 'u1', panel.id, ['r-news']);
    expect((await gw.getMember('u1'))?.roleIds.sort()).toEqual(['r-news']);
  });
});

describe('panneaux : hiérarchie de l’acteur', () => {
  it('refuse un rôle au-dessus du rôle le plus haut de l’acteur', async () => {
    const { ctx, gw } = makeCtx();
    await gw.removeRole('admin', 'r-staff');
    await gw.addRole('admin', 'r-low');
    await expect(panels.createRolePanel(ctx, actor, { channelId: CH, mode: 'buttons', roles: [{ roleId: 'r-fun', label: 'Jeux' }] })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('sondages', () => {
  const input = { channelId: CH, question: 'Quel jeu ?', options: ['A', 'B', 'C'] };

  it('valide la question et les options', async () => {
    const { ctx } = makeCtx();
    await expect(polls.createPoll(ctx, actor, { ...input, options: ['A'] })).rejects.toBeInstanceOf(ValidationError);
    await expect(polls.createPoll(ctx, actor, { ...input, options: ['A', 'a'] })).rejects.toBeInstanceOf(ValidationError);
    await expect(polls.createPoll(ctx, actor, { ...input, question: ' ' })).rejects.toBeInstanceOf(ValidationError);
    await expect(polls.createPoll(ctx, actor, { ...input, durationMs: 1000 })).rejects.toBeInstanceOf(ValidationError);
  });

  it('un double vote remplace l’ancien', async () => {
    const { ctx } = makeCtx();
    const poll = await polls.createPoll(ctx, actor, input);
    await polls.vote(ctx, poll.id, 'u1', 0);
    expect((await polls.vote(ctx, poll.id, 'u1', 2)).message).toContain('modifié');
    await polls.vote(ctx, poll.id, 'u2', 2);
    const result = await polls.closePoll(ctx, actor, poll.id);
    expect(result.options.map((o) => o.votes)).toEqual([0, 0, 2]);
    expect(result.total).toBe(2);
  });

  it('un sondage clos refuse les votes et ne se clôt pas deux fois', async () => {
    const { ctx } = makeCtx();
    const poll = await polls.createPoll(ctx, actor, input);
    await polls.closePoll(ctx, actor, poll.id);
    await expect(polls.vote(ctx, poll.id, 'u1', 0)).rejects.toBeInstanceOf(ValidationError);
    await expect(polls.closePoll(ctx, actor, poll.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse une option inconnue', async () => {
    const { ctx } = makeCtx();
    const poll = await polls.createPoll(ctx, actor, input);
    await expect(polls.vote(ctx, poll.id, 'u1', 3)).rejects.toBeInstanceOf(ValidationError);
  });

  it('se clôt à l’échéance via la tâche planifiée', async () => {
    const { ctx, gw } = makeCtx();
    const poll = await polls.createPoll(ctx, actor, { ...input, durationMs: 3_600_000 });
    await polls.vote(ctx, poll.id, 'u1', 1);
    clock.now = new Date('2026-03-01T12:59:00Z');
    await runDueJobs(ctx, registry());
    expect((await db.prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).status).toBe('open');
    clock.now = new Date('2026-03-01T13:00:01Z');
    await expect(polls.vote(ctx, poll.id, 'u2', 0)).rejects.toBeInstanceOf(ValidationError);
    await runDueJobs(ctx, registry());
    expect((await db.prisma.poll.findUniqueOrThrow({ where: { id: poll.id } })).status).toBe('closed');
    expect(gw.callsTo('editMessage')).toHaveLength(1);
  });
});
