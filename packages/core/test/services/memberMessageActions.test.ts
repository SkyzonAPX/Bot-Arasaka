import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, NotFoundError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import { deleteMemberMessage, purgeMemberMessages } from '../../src/services/memberMessageActions';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());
const actor: Actor = { source: 'dashboard', discordUserId: 'staff' };
const NOW = new Date('2026-03-01T12:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gateway = new FakeGateway({ ownerId: 'o', botId: 'b' });
  const ctx: ServiceContext = { prisma: db.prisma, gateway, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => NOW, grantsFor: () => Promise.resolve(new Set(grants)) };
  return { ctx, gateway };
}
const msg = (messageId: string, authorId: string, createdAt: Date, extra: object = {}) =>
  db.prisma.messageLog.create({ data: { guildId: 'g1', messageId, channelId: 'c1', authorId, content: 'x', createdAt, ...extra } });

describe('suppression des messages d’un membre', () => {
  it('supprime un message précis, le marque supprimé et trace l’action', async () => {
    const { ctx, gateway } = makeCtx();
    await msg('m1', 'u1', ago(5));
    await deleteMemberMessage(ctx, actor, 'u1', 'm1');
    expect(gateway.deletedMessages.has('m1')).toBe(true);
    expect((await db.prisma.messageLog.findFirstOrThrow()).deletedAt).not.toBeNull();
    expect(await db.prisma.auditLog.count({ where: { action: 'member.message.delete', targetId: 'u1' } })).toBe(1);
  });

  it('refuse un message d’un autre membre, ou inconnu, ou sans message.purge', async () => {
    const { ctx } = makeCtx();
    await msg('m1', 'u2', ago(5));
    await expect(deleteMemberMessage(ctx, actor, 'u1', 'm1')).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteMemberMessage(ctx, actor, 'u1', 'absent')).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteMemberMessage(makeCtx(['log.read']).ctx, actor, 'u2', 'm1')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('purge seulement les messages du membre sur la période, pas les autres ni les déjà supprimés', async () => {
    const { ctx, gateway } = makeCtx();
    await msg('recent', 'u1', ago(10));
    await msg('vieux', 'u1', ago(120));
    await msg('autre', 'u2', ago(10));
    await msg('deja', 'u1', ago(10), { deletedAt: ago(1) });
    const r = await purgeMemberMessages(ctx, actor, 'u1', { durationMs: 30 * 60_000 });
    expect(r).toEqual({ matched: 1, deleted: 1, failed: 0, capped: false });
    expect([...gateway.deletedMessages]).toEqual(['recent']);
    expect(await db.prisma.auditLog.count({ where: { action: 'member.messages.purge' } })).toBe(1);
  });

  it('dryRun compte sans rien supprimer', async () => {
    const { ctx, gateway } = makeCtx();
    await msg('a', 'u1', ago(10));
    await msg('b', 'u1', ago(20));
    expect(await purgeMemberMessages(ctx, actor, 'u1', { durationMs: 3_600_000, dryRun: true })).toMatchObject({ matched: 2, deleted: 0 });
    expect(gateway.deletedMessages.size).toBe(0);
  });

  it('borne la période et exige message.purge', async () => {
    const { ctx } = makeCtx();
    await expect(purgeMemberMessages(ctx, actor, 'u1', { durationMs: 1000 })).rejects.toBeInstanceOf(ValidationError);
    await expect(purgeMemberMessages(ctx, actor, 'u1', { durationMs: 40 * 86_400_000 })).rejects.toBeInstanceOf(ValidationError);
    await expect(purgeMemberMessages(makeCtx(['log.read']).ctx, actor, 'u1', { durationMs: 3_600_000 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
