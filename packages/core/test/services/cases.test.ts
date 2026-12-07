import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { listCases } from '../../src/services/cases';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'lead' };
const makeCtx = (grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => new Date(), grantsFor: () => Promise.resolve(new Set(grants)),
});
const mk = (targetId: string, extra: Record<string, unknown> = {}) => db.prisma.modCase.create({ data: { guildId: 'g1', targetId, openedBy: 'm', ...extra } });

describe('listCases', () => {
  it('filtre par statut et responsable (none = sans responsable), uniquement sur ce serveur', async () => {
    await mk('u1', { assigneeId: 'lead' });
    await mk('u2');
    await mk('u3', { status: 'closed', assigneeId: 'lead' });
    await db.prisma.modCase.create({ data: { guildId: 'autre', targetId: 'u9', openedBy: 'm' } });
    const ctx = makeCtx();
    expect((await listCases(ctx, actor)).map((c) => c.targetId).sort()).toEqual(['u1', 'u2', 'u3']);
    expect((await listCases(ctx, actor, { status: 'open' })).map((c) => c.targetId).sort()).toEqual(['u1', 'u2']);
    expect((await listCases(ctx, actor, { assigneeId: 'none' })).map((c) => c.targetId)).toEqual(['u2']);
    expect((await listCases(ctx, actor, { status: 'open', assigneeId: 'lead' })).map((c) => c.targetId)).toEqual(['u1']);
  });
  it('exige sanction.view', async () => {
    await expect(listCases(makeCtx(new Set()), actor)).rejects.toThrow(ForbiddenError);
  });
});
