import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, NotFoundError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { createReport, listReports, resolveReport } from '../../src/services/memberReports';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const actor: Actor = { source: 'dashboard', discordUserId: 'lead' };
const NOW = new Date('2026-06-17T12:00:00Z');
const makeCtx = (grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD): ServiceContext => ({
  prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
  logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => NOW, grantsFor: () => Promise.resolve(new Set(grants)),
});
const report = (over: Partial<Parameters<typeof createReport>[1]> = {}) => createReport(makeCtx(), { reporterId: 'r1', targetId: 't1', reason: 'Insultes', ...over });

describe('signalements', () => {
  it('crée un signalement numéroté sans droit de staff, journalisé', async () => {
    expect((await report()).number).toBe(1);
    expect((await report({ reporterId: 'r2' })).number).toBe(2);
    expect(await db.prisma.auditLog.count({ where: { action: 'report.create' } })).toBe(2);
  });
  it('refuse auto-signalement, motif vide ou trop long, et doublon ouvert', async () => {
    await expect(report({ targetId: 'r1' })).rejects.toThrow(ValidationError);
    await expect(report({ reason: '   ' })).rejects.toThrow(ValidationError);
    await expect(report({ reason: 'x'.repeat(301) })).rejects.toThrow(ValidationError);
    await report({ messageId: 'm1' });
    await expect(report({ messageId: 'm1' })).rejects.toThrow(/déjà signalé/);
    await expect(report({ messageId: 'm2' })).resolves.toBeDefined();
  });
  it('limite à 5 signalements par heure et par membre', async () => {
    for (let i = 0; i < 5; i++) await report({ targetId: `t${i}` });
    await expect(report({ targetId: 'autre' })).rejects.toThrow(/limite/);
    await expect(report({ reporterId: 'r2', targetId: 'autre' })).resolves.toBeDefined();
  });
  it('liste et clôture avec les bonnes permissions, une seule fois', async () => {
    const { id } = await report();
    expect((await listReports(makeCtx(), actor, { status: 'open' })).map((r) => r.id)).toEqual([id]);
    await expect(listReports(makeCtx(new Set()), actor)).rejects.toThrow(ForbiddenError);
    await expect(resolveReport(makeCtx(new Set<PermissionKey>(['sanction.view'])), actor, id, { status: 'handled' })).rejects.toThrow(ForbiddenError);
    await resolveReport(makeCtx(), actor, id, { status: 'dismissed', resolution: 'Faux positif' });
    expect(await db.prisma.report.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'dismissed', handledBy: 'lead', resolution: 'Faux positif' });
    await expect(resolveReport(makeCtx(), actor, id, { status: 'handled' })).rejects.toThrow(NotFoundError);
    expect(await listReports(makeCtx(), actor, { status: 'open' })).toEqual([]);
  });
});
