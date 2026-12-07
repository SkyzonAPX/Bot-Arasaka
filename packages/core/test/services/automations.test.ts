import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import { onMemberJoined, onMessageBurst, onSanctionCreated, runAutomation } from '../../src/services/automations';
import { loadModuleConfig, updateConfig } from '../../src/services/config';
import { recordSanction } from '../../src/services/sanctions';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const admin: Actor = { source: 'dashboard', discordUserId: 'admin' };
const NOW = new Date('2026-06-10T12:00:00Z');
const CH = '123456';

function makeCtx(grants: ReadonlySet<PermissionKey> = new Set(ALL_PERMISSIONS)) {
  const gw = new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [{ id: 'u1' }], channels: [{ id: CH, name: 'alertes', type: 'text' }] } as never);
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus: new EventBus(), logger: createLogger('silent'), guildId: 'g1', ownerIds: [],
    now: () => NOW, grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}
const enable = (ctx: ServiceContext, rules: Record<string, unknown>) => updateConfig(ctx, admin, 'automations', { alertChannelId: CH, rules });
const warn = (ctx: ServiceContext, target = 'u1') => recordSanction(ctx, { targetId: target, type: 'WARN', moderatorId: 'm', source: 'dashboard', reason: 'x' });

describe('automatisations', () => {
  it('tout est désactivé par défaut et en simulation', async () => {
    const { ctx } = makeCtx();
    const cfg = await loadModuleConfig(ctx, 'automations');
    for (const r of Object.values(cfg.rules)) expect(r).toMatchObject({ enabled: false, simulate: true });
  });
  it('règle désactivée : aucun effet ni journal', async () => {
    const { ctx, gw } = makeCtx();
    await warn(ctx); await warn(ctx); await warn(ctx);
    expect(await db.prisma.automationEvent.count()).toBe(0);
    expect(gw.callsTo('sendMessage')).toHaveLength(0);
  });
  it('simulation : journalise sans rien faire', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx, { sanctionThresholdAlert: { enabled: true, simulate: true, params: { threshold: 2 } } });
    await warn(ctx); await warn(ctx);
    const ev = await db.prisma.automationEvent.findFirstOrThrow();
    expect(ev).toMatchObject({ simulated: true, outcome: 'simulated', ruleId: 'sanctionThresholdAlert' });
    expect(gw.callsTo('sendMessage')).toHaveLength(0);
    expect(await db.prisma.securityEvent.count()).toBe(0);
  });
  it('seuil de sanctions : une seule alerte par membre et par période', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx, { sanctionThresholdAlert: { enabled: true, simulate: false, params: { threshold: 3, windowDays: 30 } } });
    await warn(ctx); await warn(ctx);
    expect(gw.callsTo('sendMessage')).toHaveLength(0);
    await warn(ctx); await warn(ctx);
    expect(gw.callsTo('sendMessage')).toHaveLength(1);
    expect(await db.prisma.securityEvent.count({ where: { kind: 'automation.sanctionThresholdAlert' } })).toBe(1);
    expect(await db.prisma.automationEvent.count({ where: { outcome: 'executed' } })).toBe(1);
  });
  it('première sanction : un dossier est créé et rattaché, pas pour la suivante', async () => {
    const { ctx } = makeCtx();
    await enable(ctx, { firstSanctionCase: { enabled: true, simulate: false } });
    const first = await warn(ctx);
    expect((await db.prisma.sanction.findUniqueOrThrow({ where: { id: first.id } })).caseId).not.toBeNull();
    await warn(ctx);
    expect(await db.prisma.modCase.count()).toBe(1);
  });
  it('arrivée d’un compte récent et rafale de messages', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx, { joinNotification: { enabled: true, simulate: false }, spamAlert: { enabled: true, simulate: false, params: { messages: 15 } } });
    await onMemberJoined(ctx, { id: 'new', username: 'n', accountCreatedAt: new Date(NOW.getTime() - 86_400_000) });
    await onMemberJoined(ctx, { id: 'old', username: 'o', accountCreatedAt: new Date('2020-01-01') });
    await onMessageBurst(ctx, 'u1', 5);
    await onMessageBurst(ctx, 'u1', 20);
    await onMessageBurst(ctx, 'u1', 25);
    expect(gw.callsTo('sendMessage')).toHaveLength(2);
  });
  it('une règle en échec n’empêche ni la sanction ni les autres règles', async () => {
    const { ctx, gw } = makeCtx();
    await enable(ctx, { firstSanctionCase: { enabled: true, simulate: false }, sanctionThresholdAlert: { enabled: true, simulate: false, params: { threshold: 2 } }, repeatBehaviorAlert: { enabled: true, simulate: false, params: { occurrences: 2 } } });
    await warn(ctx);
    gw.failNext('sendMessage', new Error('salon supprimé'));
    const s = await warn(ctx);
    expect(s.id).toBeTruthy();
    expect(await db.prisma.sanction.count()).toBe(2);
    expect(await db.prisma.automationEvent.count({ where: { outcome: 'failed' } })).toBe(1);
    expect(gw.callsTo('sendMessage')).toHaveLength(2); // la règle suivante a tout de même été exécutée
    expect(await db.prisma.modCase.count()).toBe(1);
  });
  it('runAutomation ne lève jamais d’erreur', async () => {
    const { ctx } = makeCtx();
    await expect(runAutomation({ ...ctx, prisma: undefined as never }, 'spamAlert', { type: 'burst', userId: 'u', count: 99 })).resolves.toBe('failed');
  });
  it('onSanctionCreated est exporté et utilisable', () => {
    expect(typeof onSanctionCreated).toBe('function');
  });
  it('updateConfig exige audit.settings', async () => {
    const { ctx } = makeCtx(DEFAULT_ROLES.MOD_LEAD);
    await expect(updateConfig(ctx, admin, 'automations', { enabled: false })).rejects.toThrow(ForbiddenError);
  });
});
