import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { updateConfig } from '../../src/services/config';
import { buildWeeklyReport, lastDueMoment, maybeSendWeeklyReport, sendWeeklyReportNow } from '../../src/services/reports';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const admin: Actor = { source: 'dashboard', discordUserId: 'admin' };
const CH = '123456';
let now = new Date('2026-06-17T09:00:00Z'); // mercredi
function makeCtx(grants: ReadonlySet<PermissionKey> = new Set(ALL_PERMISSIONS)) {
  const gw = new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [], channels: [{ id: CH, name: 'rapports', type: 'text' }] } as never);
  const ctx: ServiceContext = { prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => now, grantsFor: () => Promise.resolve(new Set(grants)) };
  return { ctx, gw };
}
const enable = (ctx: ServiceContext, over: Record<string, unknown> = {}) =>
  updateConfig(ctx, admin, 'automations', { weeklyReport: { enabled: true, channelId: CH, weekday: 1, hourUtc: 8, ...over } });

describe('rapport hebdomadaire', () => {
  it('lastDueMoment : dernier lundi 8 h UTC échu', () => {
    expect(lastDueMoment(new Date('2026-06-17T09:00:00Z'), 1, 8).toISOString()).toBe('2026-06-15T08:00:00.000Z');
    expect(lastDueMoment(new Date('2026-06-15T07:00:00Z'), 1, 8).toISOString()).toBe('2026-06-08T08:00:00.000Z');
    expect(lastDueMoment(new Date('2026-06-15T08:00:00Z'), 1, 8).toISOString()).toBe('2026-06-15T08:00:00.000Z');
  });
  it('désactivé par défaut : rien n’est envoyé', async () => {
    const { ctx, gw } = makeCtx();
    expect(await maybeSendWeeklyReport(ctx)).toBe(false);
    expect(gw.callsTo('sendMessage')).toHaveLength(0);
  });
  it('envoie une fois par semaine puis attend l’échéance suivante', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx);
    expect(await maybeSendWeeklyReport(ctx)).toBe(true);
    expect(await maybeSendWeeklyReport(ctx)).toBe(false);
    expect(gw.callsTo('sendMessage')).toHaveLength(1);
    now = new Date('2026-06-22T08:30:00Z'); // lundi suivant
    expect(await maybeSendWeeklyReport(ctx)).toBe(true);
    expect(gw.callsTo('sendMessage')).toHaveLength(2);
    expect(await db.prisma.auditLog.count({ where: { action: 'report.weekly' } })).toBe(2);
  });
  it('le contenu reflète les données réelles', async () => {
    const { ctx } = makeCtx();
    now = new Date('2026-06-17T09:00:00Z');
    await db.prisma.messageHourly.create({ data: { guildId: 'g1', userId: 'u1', channelId: 'c', hour: new Date('2026-06-16T10:00:00Z'), count: 7 } });
    const e = await buildWeeklyReport(ctx);
    expect(e.fields?.[0]?.value).toContain('7 messages');
  });
  it('envoi manuel : exige audit.settings et un salon', async () => {
    const { ctx } = makeCtx(DEFAULT_ROLES.MODERATOR);
    await expect(sendWeeklyReportNow(ctx, admin)).rejects.toThrow(ForbiddenError);
    const full = makeCtx();
    await expect(sendWeeklyReportNow(full.ctx, admin)).rejects.toThrow(ValidationError);
    await enable(full.ctx, { enabled: false });
    await sendWeeklyReportNow(full.ctx, admin);
    expect(full.gw.callsTo('sendMessage')).toHaveLength(1);
  });
});
