import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { auditCode } from '@arasaka/shared';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { withMaintenance } from '../../src/db/maintenance';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS } from '../../src/permissions';
import { audit } from '../../src/services/audit';
import * as retention from '../../src/services/retention';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const NOW = new Date('2026-06-01T12:00:00Z');
const admin: Actor = { source: 'dashboard', discordUserId: 'admin', correlationId: 'corr-1', commandId: 'cmd-1' };
const U = '555555';

function makeCtx() {
  const gw = new FakeGateway({
    ownerId: 'owner', botId: 'bot', roles: [],
    members: [{ id: 'owner' }, { id: 'bot', isBot: true }, { id: 'admin' }, { id: U, username: 'Alice' }],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [],
    now: () => NOW, grantsFor: () => Promise.resolve(new Set(ALL_PERMISSIONS)),
  };
  return ctx;
}

describe('audit append-only', () => {
  it('stocke correlationId, commandId, reason, oldValue et newValue', async () => {
    await audit(makeCtx(), { actor: admin, action: 'member.nickname', targetId: U, reason: 'pseudo inapproprié', oldValue: { nick: 'a' }, newValue: { nick: 'b' } });
    const row = await db.prisma.auditLog.findFirstOrThrow();
    expect(row).toMatchObject({ correlationId: 'corr-1', commandId: 'cmd-1', reason: 'pseudo inapproprié', oldValue: { nick: 'a' }, newValue: { nick: 'b' } });
  });

  it('refuse UPDATE et DELETE hors maintenance', async () => {
    await audit(makeCtx(), { actor: admin, action: 'x' });
    const { id } = await db.prisma.auditLog.findFirstOrThrow();
    await expect(db.prisma.auditLog.update({ where: { id }, data: { action: 'y' } })).rejects.toThrow(/append-only/);
    await expect(db.prisma.auditLog.delete({ where: { id } })).rejects.toThrow(/append-only/);
    await expect(db.prisma.auditLog.deleteMany({})).rejects.toThrow(/append-only/);
  });

  it('autorise la même opération dans withMaintenance', async () => {
    await audit(makeCtx(), { actor: admin, action: 'x' });
    const { id } = await db.prisma.auditLog.findFirstOrThrow();
    await withMaintenance(db.prisma, (tx) => tx.auditLog.update({ where: { id }, data: { action: 'y' } }));
    expect((await db.prisma.auditLog.findUniqueOrThrow({ where: { id } })).action).toBe('y');
    await expect(db.prisma.auditLog.update({ where: { id }, data: { action: 'z' } })).rejects.toThrow(/append-only/);
  });

  it('protège aussi les tables d’activité, mais pas MessageHourly', async () => {
    const ev = await db.prisma.voiceEvent.create({ data: { guildId: 'g1', userId: U, kind: 'join', at: NOW } });
    await expect(db.prisma.voiceEvent.delete({ where: { id: ev.id } })).rejects.toThrow(/append-only/);
    const h = { guildId: 'g1', userId: U, channelId: 'c', hour: NOW };
    await db.prisma.messageHourly.create({ data: { ...h, count: 1 } });
    await db.prisma.messageHourly.update({ where: { guildId_userId_channelId_hour: h }, data: { count: 2 } });
  });

  it('permet de fermer une session vocale ouverte, une seule fois, sans la réécrire', async () => {
    const s = await db.prisma.voiceSession.create({ data: { guildId: 'g1', userId: U, channelId: 'c', startedAt: NOW } });
    await expect(db.prisma.voiceSession.update({ where: { id: s.id }, data: { channelId: 'd' } })).rejects.toThrow(/append-only/);
    await db.prisma.voiceSession.update({ where: { id: s.id }, data: { endedAt: NOW, durationSec: 60, origin: 'inferred' } });
    await expect(db.prisma.voiceSession.update({ where: { id: s.id }, data: { durationSec: 1 } })).rejects.toThrow(/append-only/);
    await expect(db.prisma.voiceSession.delete({ where: { id: s.id } })).rejects.toThrow(/append-only/);
  });

  it('l’effacement d’un membre fonctionne toujours et laisse une trace non nominative', async () => {
    const ctx = makeCtx();
    await db.prisma.memberProfile.create({ data: { guildId: 'g1', userId: U, username: 'Alice', roleIds: [] } });
    await audit(ctx, { actor: admin, action: 'note.add', targetId: U, before: { a: 1 } });
    const { erasedRef } = await retention.eraseMemberData(ctx, admin, U);
    const rows = await db.prisma.auditLog.findMany({ where: { action: 'note.add' } });
    expect(rows[0]).toMatchObject({ targetId: erasedRef });
  });

  it('purgeExpired fonctionne toujours', async () => {
    await expect(retention.purgeExpired(makeCtx())).resolves.toBeDefined();
  });

  it('auditCode normalise les actions', () => {
    expect(auditCode('member.nickname')).toBe('NICKNAME_CHANGE');
    expect(auditCode('foo.bar-baz')).toBe('FOO_BAR_BAZ');
  });
});
