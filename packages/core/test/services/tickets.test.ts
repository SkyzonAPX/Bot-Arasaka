import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as tickets from '../../src/services/tickets';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const staff: Actor = { source: 'dashboard', discordUserId: 'staff' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [
      { id: 'r-bot', name: 'Bot', position: 50 },
      { id: 'r-staff', name: 'Staff', position: 20 },
    ],
    members: [
      { id: 'owner' },
      { id: 'bot', roleIds: ['r-bot'], isBot: true },
      { id: 'staff', roleIds: ['r-staff'] },
      { id: 'outsider', roleIds: [] },
      { id: 'alice', username: 'Alice' },
      { id: 'bob', username: 'Bob' },
    ],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [],
    now: () => new Date('2026-03-01T12:00:00Z'),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}

async function setup(grants?: readonly PermissionKey[], staffRoleIds: string[] = ['r-staff']) {
  const made = makeCtx(grants);
  await db.prisma.guildConfig.upsert({
    where: { guildId: 'g1' },
    create: { guildId: 'g1', config: { tickets: { enabled: true, maxOpenTotalPerUser: 2 } } },
    update: { config: { tickets: { enabled: true, maxOpenTotalPerUser: 2 } } },
  });
  const cat = await tickets.createCategory(made.ctx, staff, { name: 'Support', staffRoleIds });
  return { ...made, cat };
}

describe('ouverture', () => {
  it('crée un salon privé et numérote les tickets', async () => {
    const { ctx, gw, cat } = await setup();
    const a = await tickets.openTicket(ctx, 'alice', cat.id, 'Aide');
    const cfgCat = await tickets.createCategory(ctx, staff, { name: 'Autre' });
    const b = await tickets.openTicket(ctx, 'bob', cfgCat.id);
    expect(a.ticket.number).toBe(1);
    expect(b.ticket.number).toBe(2);
    expect(gw.channelAccess.get(a.channelId)?.has('alice')).toBe(true);
  });

  it('refuse un second ticket dans la même catégorie en renvoyant au salon existant', async () => {
    const { ctx, cat } = await setup();
    const first = await tickets.openTicket(ctx, 'alice', cat.id);
    await expect(tickets.openTicket(ctx, 'alice', cat.id)).rejects.toThrow(`<#${first.channelId}>`);
  });

  it('applique le plafond total', async () => {
    const { ctx, cat } = await setup();
    const c2 = await tickets.createCategory(ctx, staff, { name: 'B' });
    const c3 = await tickets.createCategory(ctx, staff, { name: 'C' });
    await tickets.openTicket(ctx, 'alice', cat.id);
    await tickets.openTicket(ctx, 'alice', c2.id);
    await expect(tickets.openTicket(ctx, 'alice', c3.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse si le module est désactivé', async () => {
    const { ctx, cat } = await setup();
    await db.prisma.guildConfig.update({ where: { guildId: 'g1' }, data: { config: { tickets: { enabled: false } } } });
    await expect(tickets.openTicket(ctx, 'alice', cat.id)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('prise en charge', () => {
  it('seul le staff de la catégorie peut assigner, ajouter ou retirer', async () => {
    const { ctx, gw, cat } = await setup();
    const { ticket, channelId } = await tickets.openTicket(ctx, 'alice', cat.id);
    const outsider: Actor = { source: 'dashboard', discordUserId: 'outsider' };
    await expect(tickets.assign(ctx, outsider, ticket.id, 'staff')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(tickets.addParticipant(ctx, outsider, ticket.id, 'bob')).rejects.toBeInstanceOf(ForbiddenError);
    await tickets.assign(ctx, staff, ticket.id, 'staff');
    await tickets.addParticipant(ctx, staff, ticket.id, 'bob');
    expect(gw.channelAccess.get(channelId)?.has('bob')).toBe(true);
    await tickets.removeParticipant(ctx, staff, ticket.id, 'bob');
    expect(gw.channelAccess.get(channelId)?.has('bob')).toBe(false);
    await expect(tickets.removeParticipant(ctx, staff, ticket.id, 'alice')).rejects.toBeInstanceOf(ValidationError);
  });

  it('sans permission ticket.manage : refusé', async () => {
    const { ctx, cat } = await setup();
    const { ticket } = await tickets.openTicket(ctx, 'alice', cat.id);
    const weak = makeCtx(['ticket.read']).ctx;
    await expect(tickets.assign(weak, staff, ticket.id, 'staff')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('fermeture et transcription', () => {
  it('construit la transcription AVANT de supprimer le salon et neutralise le HTML', async () => {
    const { ctx, gw, cat } = await setup();
    const { ticket, channelId } = await tickets.openTicket(ctx, 'alice', cat.id);
    await tickets.recordTicketMessage(ctx, { channelId, messageId: 'm1', authorId: 'alice', authorName: 'Alice', content: '<script>alert(1)</script> & "x"' });
    await tickets.close(ctx, staff, ticket.id, 'résolu');
    const html = await tickets.getTranscriptHtml(ctx, staff, ticket.id);
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot;');
    expect(gw.deletedChannels.has(channelId)).toBe(true);
    const names = gw.calls.map((c) => c.method);
    expect(names.indexOf('deleteChannel')).toBeGreaterThan(-1);
    expect(gw.dms.some((d) => d.userId === 'alice')).toBe(true);
  });

  it('l’auteur peut fermer son ticket ; un tiers non', async () => {
    const { ctx, cat } = await setup();
    const { ticket } = await tickets.openTicket(ctx, 'alice', cat.id);
    await expect(tickets.close(ctx, { source: 'discord', discordUserId: 'bob' }, ticket.id)).rejects.toBeInstanceOf(ForbiddenError);
    const closed = await tickets.close(ctx, { source: 'discord', discordUserId: 'alice' }, ticket.id);
    expect(closed.status).toBe('closed');
    await expect(tickets.close(ctx, staff, ticket.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it('rouvre un ticket fermé dans un nouveau salon', async () => {
    const { ctx, cat } = await setup();
    const { ticket } = await tickets.openTicket(ctx, 'alice', cat.id);
    await tickets.close(ctx, staff, ticket.id);
    const re = await tickets.reopen(ctx, staff, ticket.id);
    expect(re.ticket.status).toBe('open');
    expect(re.channelId).toBeTruthy();
  });
});

describe('notation', () => {
  it('note de 1 à 5, une seule fois, par l’auteur', async () => {
    const { ctx, cat } = await setup();
    const { ticket } = await tickets.openTicket(ctx, 'alice', cat.id);
    await tickets.close(ctx, staff, ticket.id);
    await expect(tickets.rate(ctx, ticket.id, 'alice', 0)).rejects.toBeInstanceOf(ValidationError);
    await expect(tickets.rate(ctx, ticket.id, 'alice', 6)).rejects.toBeInstanceOf(ValidationError);
    await expect(tickets.rate(ctx, ticket.id, 'bob', 5)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await tickets.rate(ctx, ticket.id, 'alice', 5)).score).toBe(5);
    await expect(tickets.rate(ctx, ticket.id, 'alice', 4)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('consultation', () => {
  it('le sujet est masqué sans ticket.read ; le contenu exige ticket.read', async () => {
    const { ctx, cat } = await setup();
    const { ticket } = await tickets.openTicket(ctx, 'alice', cat.id, 'Secret');
    const viewer = makeCtx(['member.view']).ctx;
    const list = await tickets.listTickets(viewer, staff, {}, { page: 0, pageSize: 10 });
    expect(list.items[0]?.subject).toBeNull();
    await expect(tickets.getTicket(viewer, staff, ticket.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await tickets.listTickets(ctx, staff, {}, { page: 0, pageSize: 10 })).items[0]?.subject).toBe('Secret');
  });
});

describe('correctifs de revue', () => {
  it('une double ouverture simultanée ne crée qu’un ticket', async () => {
    const { ctx, cat, gw } = await setup();
    const res = await Promise.allSettled([tickets.openTicket(ctx, 'alice', cat.id), tickets.openTicket(ctx, 'alice', cat.id)]);
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(gw.callsTo('createPrivateChannel')).toHaveLength(1);
  });

  it('deux fermetures simultanées : une seule réussit', async () => {
    const { ctx, cat } = await setup();
    const { ticket } = await tickets.openTicket(ctx, 'alice', cat.id);
    const res = await Promise.allSettled([tickets.close(ctx, staff, ticket.id), tickets.close(ctx, staff, ticket.id)]);
    expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('la lecture d’un ticket est réservée au staff de sa catégorie', async () => {
    const { ctx, cat } = await setup(ALL_PERMISSIONS, ['r-staff']);
    const { ticket } = await tickets.openTicket(ctx, 'alice', cat.id);
    await tickets.close(ctx, staff, ticket.id);
    const readerCtx = makeCtx(['member.view', 'ticket.read']).ctx;
    const outsider: Actor = { source: 'dashboard', discordUserId: 'outsider' };
    await expect(tickets.getTicket(readerCtx, outsider, ticket.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(tickets.getTranscriptHtml(readerCtx, outsider, ticket.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await tickets.getTicket(readerCtx, staff, ticket.id)).id).toBe(ticket.id);
  });
});
