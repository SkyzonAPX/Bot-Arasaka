import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityIngestor } from '../../src/activity/ingestor';
import type { ServiceContext } from '../../src/context';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import * as act from '../../src/services/activity';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

let clock = new Date('2026-06-01T12:00:00Z');
const U = '555555';
function setup() {
  const gw = new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [{ id: U }] });
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [],
    now: () => clock, grantsFor: () => Promise.resolve(new Set()),
  };
  return { ctx, gw, ing: new ActivityIngestor(ctx) };
}
const msg = (over: Partial<Parameters<typeof act.recordMessage>[2]> = {}) => ({ messageId: 'm1', channelId: 'c1', userId: U, kind: 'create' as const, length: 12, attachments: 1, isBot: false, ...over });

describe('messages', () => {
  it('enregistre l’événement, incrémente l’agrégat horaire et le compteur', async () => {
    const { ctx, ing } = setup();
    await db.prisma.memberProfile.create({ data: { guildId: 'g1', userId: U, username: 'a', roleIds: [] } });
    act.recordMessage(ing, ctx, msg());
    act.recordMessage(ing, ctx, msg({ messageId: 'm2' }));
    await ing.flush();
    expect(await db.prisma.messageEvent.count()).toBe(2);
    expect((await db.prisma.messageHourly.findFirstOrThrow()).count).toBe(2);
    expect((await db.prisma.memberProfile.findFirstOrThrow()).messageCount).toBe(2);
  });
  it('ignore les bots', async () => {
    const { ctx, ing } = setup();
    act.recordMessage(ing, ctx, msg({ isBot: true }));
    await ing.flush();
    expect(await db.prisma.messageEvent.count()).toBe(0);
  });
  it('ne stocke jamais le contenu (colonnes : longueur et pièces jointes seulement)', async () => {
    const { ctx, ing } = setup();
    act.recordMessage(ing, ctx, msg());
    await ing.flush();
    const row = await db.prisma.messageEvent.findFirstOrThrow();
    expect(Object.keys(row).sort()).toEqual(['at', 'attachments', 'channelId', 'guildId', 'id', 'kind', 'length', 'messageId', 'userId']);
  });
  it('une panne de base pendant l’enregistrement ne lève rien', () => {
    const { ctx } = setup();
    const broken = new ActivityIngestor(ctx);
    broken.enqueue = () => { throw new Error('boom'); };
    expect(() => act.recordMessage(broken, ctx, msg())).not.toThrow();
  });
});

describe('vocal', () => {
  const f = (channelId?: string, mute = false, deaf = false) => ({ channelId, mute, deaf });
  it('join → move → leave : 3 événements, 2 sessions avec durées', async () => {
    const { ctx, ing } = setup();
    clock = new Date('2026-06-01T12:00:00Z');
    act.recordVoiceState(ing, ctx, { userId: U, after: f('v1') });
    clock = new Date('2026-06-01T12:10:00Z');
    act.recordVoiceState(ing, ctx, { userId: U, before: f('v1'), after: f('v2') });
    clock = new Date('2026-06-01T12:15:00Z');
    act.recordVoiceState(ing, ctx, { userId: U, before: f('v2') });
    await ing.flush();
    expect((await db.prisma.voiceEvent.findMany({ orderBy: { at: 'asc' } })).map((e) => e.kind)).toEqual(['join', 'move', 'leave']);
    const sessions = await db.prisma.voiceSession.findMany({ orderBy: { startedAt: 'asc' } });
    expect(sessions.map((s) => s.durationSec)).toEqual([600, 300]);
    expect(sessions.map((s) => s.channelId)).toEqual(['v1', 'v2']);
  });
  it('mute puis unmute : 2 événements', async () => {
    const { ctx, ing } = setup();
    act.recordVoiceState(ing, ctx, { userId: U, before: f('v1'), after: f('v1', true) });
    act.recordVoiceState(ing, ctx, { userId: U, before: f('v1', true), after: f('v1') });
    await ing.flush();
    expect((await db.prisma.voiceEvent.findMany({ orderBy: { id: 'asc' } })).map((e) => e.kind).sort()).toEqual(['mute', 'unmute']);
  });
  it('closeOrphanVoiceSessions ferme avec origin inferred', async () => {
    const { ctx } = setup();
    await db.prisma.voiceSession.create({ data: { guildId: 'g1', userId: U, channelId: 'v1', startedAt: new Date('2026-06-01T10:00:00Z') } });
    await db.prisma.voiceEvent.create({ data: { guildId: 'g1', userId: U, kind: 'join', channelId: 'v1', at: new Date('2026-06-01T10:30:00Z') } });
    expect(await act.closeOrphanVoiceSessions(ctx)).toBe(1);
    const s = await db.prisma.voiceSession.findFirstOrThrow();
    expect(s).toMatchObject({ origin: 'inferred', durationSec: 1800 });
  });
  it('rouvre les sessions des membres déjà en vocal', async () => {
    const { ctx, gw } = setup();
    gw.voiceStates = [{ userId: U, channelId: 'v9' }];
    expect(await act.reopenPresentVoiceSessions(ctx)).toBe(1);
    expect(await db.prisma.voiceSession.count({ where: { endedAt: null, origin: 'inferred' } })).toBe(1);
  });
});

describe('rôles, pseudonymes, cycle de vie', () => {
  it('diff de rôles → RoleChange', async () => {
    const { ctx, ing } = setup();
    act.recordRoleDiff(ing, ctx, { userId: U, added: ['r1', 'r2'], removed: ['r3'] });
    await ing.flush();
    expect((await db.prisma.roleChange.findMany()).map((r) => `${r.kind}:${r.roleId}`).sort()).toEqual(['add:r1', 'add:r2', 'remove:r3']);
  });
  it('changement de pseudonyme', async () => {
    const { ctx, ing } = setup();
    act.recordNicknameChange(ing, ctx, { userId: U, oldNick: 'a', newNick: 'b' });
    await ing.flush();
    expect(await db.prisma.nicknameChange.findFirstOrThrow()).toMatchObject({ oldNick: 'a', newNick: 'b' });
  });
  it('détecte le retour d’un membre parti', async () => {
    const { ctx, ing } = setup();
    await act.recordMemberLifecycle(ing, ctx, { userId: U, kind: 'join' });
    await db.prisma.memberProfile.create({ data: { guildId: 'g1', userId: U, username: 'a', roleIds: [], leftAt: new Date() } });
    await act.recordMemberLifecycle(ing, ctx, { userId: U, kind: 'join' });
    await ing.flush();
    expect((await db.prisma.activityEvent.findMany()).map((e) => e.type).sort()).toEqual(['member.join', 'member.rejoin']);
  });
});
