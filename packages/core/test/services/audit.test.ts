import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import { ForbiddenError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { audit, requirePermission } from '../../src/services/audit';
import { FakeGateway } from '../../src/testing/FakeGateway';
import type { ServiceContext } from '../../src/context';
import type { PermissionKey } from '../../src/permissions';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'mod-1' };

function makeCtx(grants: PermissionKey[]): ServiceContext {
  return {
    prisma: db.prisma,
    gateway: new FakeGateway({ ownerId: 'o', botId: 'b' }),
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date('2026-01-01T00:00:00Z'),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
}

describe('requirePermission', () => {
  it('refuse et trace un audit « denied »', async () => {
    const ctx = makeCtx(['member.view']);
    await expect(requirePermission(ctx, actor, 'member.ban', { targetId: 'u1' })).rejects.toBeInstanceOf(ForbiddenError);
    const row = await db.prisma.auditLog.findFirstOrThrow({ where: { guildId: 'g1' } });
    expect(row.outcome).toBe('denied');
    expect(row.action).toBe('permission.denied');
    expect(row.actorId).toBe('mod-1');
    expect(row.targetId).toBe('u1');
    expect(row.meta).toMatchObject({ permission: 'member.ban' });
  });

  it('autorise sans écrire d’audit', async () => {
    const ctx = makeCtx(['member.ban']);
    await expect(requirePermission(ctx, actor, 'member.ban')).resolves.toBeUndefined();
    expect(await db.prisma.auditLog.count()).toBe(0);
  });
});

describe('audit', () => {
  it('ne persiste jamais de token ou de secret', async () => {
    const ctx = makeCtx([]);
    await audit(ctx, {
      actor,
      action: 'config.update',
      before: { token: 'abc' },
      after: { nested: { clientSecret: 'def', ok: 1 } },
      meta: { Authorization: 'Bearer z' },
    });
    const row = await db.prisma.auditLog.findFirstOrThrow({ where: { guildId: 'g1' } });
    const dump = JSON.stringify(row);
    expect(dump).not.toContain('abc');
    expect(dump).not.toContain('def');
    expect(dump).not.toContain('Bearer z');
    expect(dump).toContain('"ok":1');
  });

  it('enregistre la source et l’IP du web', async () => {
    const ctx = makeCtx([]);
    await audit(ctx, { actor: { ...actor, ip: '1.2.3.4', userAgent: 'UA' }, action: 'x' });
    const row = await db.prisma.auditLog.findFirstOrThrow({});
    expect(row.source).toBe('dashboard');
    expect(row.ip).toBe('1.2.3.4');
    expect(row.userAgent).toBe('UA');
  });
});
