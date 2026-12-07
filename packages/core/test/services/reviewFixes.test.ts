import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityIngestor } from '../../src/activity/ingestor';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { closeAllOpenVoiceSessions, recordVoiceState } from '../../src/services/activity';
import { onMessageTimes, onSanctionCreated } from '../../src/services/automations';
import * as bulk from '../../src/services/bulk';
import { updateConfig } from '../../src/services/config';
import { recordSanction } from '../../src/services/sanctions';
import { listRoleChanges } from '../../src/services/memberHistory';
import { searchMembers } from '../../src/services/memberSearch';
import * as retention from '../../src/services/retention';
import { staffActivity } from '../../src/services/staffStats';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const admin: Actor = { source: 'dashboard', discordUserId: 'admin' };
let clock = new Date('2026-06-01T12:00:00Z');
const U = '555555';
function makeCtx(grants: ReadonlySet<PermissionKey> | readonly PermissionKey[] = ALL_PERMISSIONS): ServiceContext {
  const gw = new FakeGateway({
    ownerId: 'owner', botId: 'bot',
    roles: [{ id: 'r-bot', name: 'Bot', position: 50 }, { id: 'r-hi', name: 'Haut', position: 30 }, { id: 'r-lo', name: 'Bas', position: 5 }],
    members: [{ id: 'owner' }, { id: 'bot', roleIds: ['r-bot'], isBot: true }, { id: 'admin', roleIds: ['r-hi'] }, { id: 'boss', roleIds: ['r-hi'] }, { id: U, username: 'Alice', roleIds: ['r-lo'] }],
  });
  return { prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => clock, grantsFor: () => Promise.resolve(new Set(grants)) };
}

describe('ingestor : échec partiel', () => {
  it('ne perd pas les lignes des autres tables et abandonne une ligne qui échoue toujours', async () => {
    const ctx = makeCtx();
    const ing = new ActivityIngestor(ctx, { batchSize: 10 });
    const at = clock;
    let failMessages = true;
    const real = ctx.prisma.messageEvent.createMany.bind(ctx.prisma.messageEvent);
    (ctx.prisma.messageEvent as { createMany: unknown }).createMany = (a: never) => (failMessages ? Promise.reject(new Error('db')) : real(a));
    ing.enqueue({ table: 'messageEvent', data: { guildId: 'g1', userId: 'u', channelId: 'c', messageId: 'm', kind: 'create', at } });
    ing.enqueue({ table: 'voiceEvent', data: { guildId: 'g1', userId: 'u', kind: 'join', at } });
    await ing.flush();
    failMessages = false;
    await ing.flush();
    expect(await db.prisma.voiceEvent.count()).toBe(1);
    expect(await db.prisma.messageEvent.count()).toBe(1);
    // ligne empoisonnée : abandonnée et comptée après plusieurs essais, la file se vide
    failMessages = true;
    ing.enqueue({ table: 'messageEvent', data: { guildId: 'g1', userId: 'u', channelId: 'c', messageId: 'm2', kind: 'create', at } });
    for (let i = 0; i < 6; i++) await ing.flush();
    expect(ing.stats.dropped).toBe(1);
    expect(ing.stats.queued).toBe(0);
  });
});

describe('sessions vocales', () => {
  it('une sortie observée reste `discord` ; l’arrêt propre ferme les sessions ouvertes avec leur durée', async () => {
    const ctx = makeCtx();
    const ing = new ActivityIngestor(ctx);
    const flags = { channelId: 'v1', mute: false, deaf: false };
    recordVoiceState(ing, ctx, { userId: 'a', after: flags });
    recordVoiceState(ing, ctx, { userId: 'b', after: flags });
    await ing.flush();
    clock = new Date('2026-06-01T12:30:00Z');
    recordVoiceState(ing, ctx, { userId: 'a', before: flags });
    await ing.flush();
    expect(await closeAllOpenVoiceSessions(ctx)).toBe(1);
    const a = await db.prisma.voiceSession.findFirstOrThrow({ where: { userId: 'a' } });
    const b = await db.prisma.voiceSession.findFirstOrThrow({ where: { userId: 'b' } });
    expect(a).toMatchObject({ origin: 'discord', durationSec: 1800 });
    expect(b).toMatchObject({ origin: 'inferred', durationSec: 1800 });
    clock = new Date('2026-06-01T12:00:00Z');
  });
});

describe('historique : pagination avec horodatages identiques', () => {
  it('ne saute aucune ligne quand une page coupe un groupe de même date', async () => {
    const at = new Date('2026-05-01T10:00:00Z');
    await db.prisma.roleChange.createMany({ data: Array.from({ length: 5 }, (_, i) => ({ guildId: 'g1', userId: U, roleId: `r${i}`, kind: 'add', origin: 'discord', at })) });
    await db.prisma.roleChange.create({ data: { guildId: 'g1', userId: U, roleId: 'old', kind: 'add', origin: 'discord', at: new Date('2026-04-01T10:00:00Z') } });
    const seen: string[] = [];
    let before: Date | undefined;
    for (let i = 0; i < 5; i++) {
      const page = await listRoleChanges(makeCtx(), admin, U, { limit: 2, ...(before ? { before } : {}) });
      seen.push(...page.items.map((r) => r.roleId));
      if (!page.nextBefore) break;
      before = page.nextBefore;
    }
    expect(seen.sort()).toEqual(['old', 'r0', 'r1', 'r2', 'r3', 'r4']);
  });
});

describe('automatisations', () => {
  it('ne réagissent qu’aux sanctions visant un membre (pas pseudonymes, rôles, purge)', async () => {
    const ctx = makeCtx();
    await updateConfig(ctx, admin, 'automations', { rules: { firstSanctionCase: { enabled: true, simulate: true } } });
    const base = { id: 's', guildId: 'g1', targetId: U, moderatorId: 'm', caseId: null, createdAt: clock } as never;
    for (const type of ['NICKNAME', 'ROLE', 'UNBAN', 'PURGE']) await onSanctionCreated(ctx, { ...(base as object), type } as never);
    await onSanctionCreated(ctx, { ...(base as object), type: 'PURGE', targetId: 'channel-1' } as never);
    expect(await db.prisma.automationEvent.count()).toBe(0);
    await recordSanction(ctx, { targetId: U, type: 'WARN', moderatorId: 'm', source: 'dashboard', reason: 'x' });
    expect(await db.prisma.automationEvent.count()).toBe(1);
  });

  it('la rafale respecte la fenêtre configurée (30 messages en 60 s)', async () => {
    const ctx = makeCtx();
    await updateConfig(ctx, admin, 'automations', { rules: { spamAlert: { enabled: true, simulate: true, params: { messages: 30, windowSeconds: 60 } } } });
    const now = Date.now();
    await onMessageTimes(ctx, 'u1', Array.from({ length: 29 }, (_, i) => now - i * 1000), now);
    expect(await db.prisma.automationEvent.count()).toBe(0);
    await onMessageTimes(ctx, 'u1', Array.from({ length: 30 }, (_, i) => now - i * 1500), now);
    expect(await db.prisma.automationEvent.count()).toBe(1);
  });
});

describe('actions groupées', () => {
  it('note.add n’atteint pas une cible refusée par la hiérarchie', async () => {
    const ctx = makeCtx();
    const prep = await bulk.prepareBulk(ctx, { source: 'dashboard', discordUserId: 'admin' }, { action: 'note.add', targetIds: ['boss', U], params: { content: 'x' } });
    expect(prep.preview.find((p) => p.targetId === 'boss')?.allowed).toBe(false);
    expect(prep.preview.find((p) => p.targetId === U), JSON.stringify(prep.preview)).toMatchObject({ allowed: true });
    const res = await bulk.executeBulk(ctx, { source: 'dashboard', discordUserId: 'admin' }, prep.token);
    expect(res.results.find((r) => r.targetId === 'boss')?.ok).toBe(false);
    expect(res.succeeded).toBe(1);
    expect((await db.prisma.staffNote.findMany()).map((n) => n.targetId)).toEqual([U]);
  });
});

describe('recherche de membres', () => {
  it('refuse le tri par activité sans activity.read', async () => {
    const ctx = makeCtx(DEFAULT_ROLES.READER);
    await expect(searchMembers(ctx, admin, { sort: 'activity_desc' }, {})).rejects.toBeInstanceOf(ForbiddenError);
    await expect(searchMembers(ctx, admin, { sort: 'name' }, {})).resolves.toBeTruthy();
  });
});

describe('statistiques du staff', () => {
  it('agrège en base et refuse une période de plus de 400 jours', async () => {
    const ctx = makeCtx();
    await db.prisma.auditLog.createMany({ data: Array.from({ length: 3 }, (_, i) => ({ guildId: 'g1', actorId: 'mod', source: 'dashboard', action: 'moderation.warn', createdAt: new Date(Date.UTC(2026, 4, 10 + i, 8)) })) });
    const out = await staffActivity(ctx, admin, { from: new Date('2026-05-01'), to: new Date('2026-06-01'), bucket: 'day' });
    expect(out.rows[0]).toMatchObject({ actorId: 'mod', warns: 3, total: 3 });
    expect(out.rows[0]!.byBucket).toEqual([{ bucket: '2026-05-10', count: 1 }, { bucket: '2026-05-11', count: 1 }, { bucket: '2026-05-12', count: 1 }]);
    await expect(staffActivity(ctx, admin, { from: new Date('2024-01-01'), to: new Date('2026-06-01') })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('export des entrées expirées', () => {
  it('masque adresse IP et navigateur sans audit.settings', async () => {
    await db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'x', source: 'dashboard', action: 'a', ip: '9.9.9.9', userAgent: 'UA-secret', createdAt: new Date('2020-01-01') } });
    const lead = makeCtx(DEFAULT_ROLES.MOD_LEAD);
    expect((await retention.exportExpiredAudit(lead, admin)).body).not.toMatch(/9\.9\.9\.9|UA-secret/);
    expect((await retention.exportExpiredAudit(makeCtx(ALL_PERMISSIONS), admin)).body).toContain('9.9.9.9');
  });
});

describe('effacement', () => {
  it('efface aussi l’identifiant cité dans meta/newValue d’autres entrées, et la référence n’est pas un hachage reproductible', async () => {
    await db.prisma.memberProfile.create({ data: { guildId: 'g1', userId: U, username: 'Alice', roleIds: [] } });
    await db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'mod', source: 'dashboard', action: 'case.assign', newValue: { assigneeId: U }, meta: { filter: { targetId: U } } } });
    await db.prisma.securityEvent.create({ data: { guildId: 'g1', kind: 'x', level: 'info', summary: `Compte ${U} récent`, data: { userId: U } } });
    await db.prisma.modCase.create({ data: { guildId: 'g1', targetId: 'other', openedBy: 'm', assigneeId: U } });
    const { erasedRef } = await retention.eraseMemberData(makeCtx(), admin, U);
    const dump = JSON.stringify([await db.prisma.auditLog.findMany(), await db.prisma.securityEvent.findMany(), await db.prisma.modCase.findMany()]);
    expect(dump).not.toContain(U);
    expect(erasedRef).toMatch(/^erased:[0-9a-f]{16}$/);
  });
});
