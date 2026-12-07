import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import { updateConfig } from '../../src/services/config';
import * as security from '../../src/services/security';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
const clock = { now: new Date('2026-03-01T12:00:00Z') };
beforeEach(async () => {
  await db.reset();
  security.resetSecurityWindows();
  clock.now = new Date('2026-03-01T12:00:00Z');
});

const admin: Actor = { source: 'dashboard', discordUserId: 'admin' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS, ownerIds: string[] = []) {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [{ id: '10001', name: 'Bot', position: 50 }, { id: '10002', name: 'Membre', position: 1 }, { id: '10003', name: 'Haut', position: 60 }],
    members: [
      { id: 'owner' }, { id: 'bot', roleIds: ['10001'], isBot: true }, { id: 'staff', roleIds: ['10002'] }, { id: 'big', roleIds: ['10003'] },
      ...Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, roleIds: ['10002'], accountCreatedAt: new Date('2025-01-01') })),
    ],
    channels: [
      { id: '20001', name: 'general', type: 'text' },
      { id: '20002', name: 'annonces', type: 'text' },
      { id: '20003', name: 'regles', type: 'text' },
      { id: '20004', name: 'vocal', type: 'voice' },
    ],
  });
  const alerts: string[] = [];
  const bus = new EventBus();
  bus.on('security.alert', (e) => void alerts.push(e.data.kind));
  const ctx: ServiceContext = {
    prisma: db.prisma, gateway: gw, bus, logger: createLogger('silent'), guildId: 'g1', ownerIds,
    now: () => new Date(clock.now),
    grantsFor: (a) => Promise.resolve(a.source === 'automod' ? new Set(ALL_PERMISSIONS) : new Set(grants)),
  };
  return { ctx, gw, alerts };
}

const join = (id: string, over: object = {}) => ({ id, username: id, accountCreatedAt: new Date('2025-01-01'), ...over });
const cfg = (ctx: ServiceContext, patch: object) => updateConfig(ctx, admin, 'security', { enabled: true, ...patch });

describe('arrivées massives', () => {
  it('N arrivées dans la fenêtre → événement + alerte, aucune action sans règle', async () => {
    const { ctx, gw, alerts } = makeCtx();
    await cfg(ctx, { joinBurst: { count: 5, windowSec: 30 } });
    for (let i = 0; i < 5; i++) await security.onMemberJoin(ctx, join(`n${i}`));
    expect(alerts).toEqual(['joinBurst']);
    expect(await db.prisma.securityEvent.count({ where: { kind: 'joinBurst' } })).toBe(1);
    expect(gw.callsTo('kickMember')).toHaveLength(0);
    expect(gw.callsTo('banMember')).toHaveLength(0);
    expect(await db.prisma.sanction.count()).toBe(0);
  });

  it('en dessous du seuil, ou hors fenêtre → rien', async () => {
    const { ctx, alerts } = makeCtx();
    await cfg(ctx, { joinBurst: { count: 5, windowSec: 30 } });
    for (let i = 0; i < 4; i++) await security.onMemberJoin(ctx, join(`n${i}`));
    clock.now = new Date(clock.now.getTime() + 60_000);
    await security.onMemberJoin(ctx, join('n4'));
    expect(alerts).toEqual([]);
  });

  it('module désactivé → rien', async () => {
    const { ctx, alerts } = makeCtx();
    for (let i = 0; i < 12; i++) await security.onMemberJoin(ctx, join(`n${i}`));
    expect(alerts).toEqual([]);
  });

  it('avec une règle d’action activée → kick, sauf staff et rang protégé', async () => {
    const { ctx, gw } = makeCtx(ALL_PERMISSIONS, ['staff']);
    await cfg(ctx, { joinBurst: { count: 4, windowSec: 30 }, autoActions: { joinBurstAction: 'kick' } });
    for (const id of ['n0', 'n1', 'staff', 'big']) await security.onMemberJoin(ctx, join(id));
    const kicked = gw.callsTo('kickMember').map((c) => c.args[0]);
    expect(kicked.sort()).toEqual(['n0', 'n1']);
  });

  it('deux déclenchements rapprochés ne créent pas d’alertes en double', async () => {
    const { ctx, alerts } = makeCtx();
    await cfg(ctx, { joinBurst: { count: 3, windowSec: 30 } });
    for (let i = 0; i < 8; i++) await security.onMemberJoin(ctx, join(`n${i}`));
    expect(alerts).toEqual(['joinBurst']);
    clock.now = new Date(clock.now.getTime() + 301_000);
    for (let i = 0; i < 3; i++) await security.onMemberJoin(ctx, join(`n${i}`));
    expect(alerts).toEqual(['joinBurst', 'joinBurst']);
  });

  it('compte trop récent signalé selon le seuil', async () => {
    const { ctx, alerts } = makeCtx();
    await cfg(ctx, { newAccountMinAgeDays: 7 });
    await security.onMemberJoin(ctx, join('n0', { accountCreatedAt: new Date('2026-02-28') }));
    await security.onMemberJoin(ctx, join('n1', { accountCreatedAt: new Date('2024-01-01') }));
    expect(alerts).toEqual(['newAccount']);
  });

  it('le niveau renforcé abaisse les seuils', async () => {
    const { ctx, alerts } = makeCtx();
    await cfg(ctx, { joinBurst: { count: 10, windowSec: 30 } });
    await security.setProtectionLevel(ctx, admin, 'enhanced');
    for (let i = 0; i < 5; i++) await security.onMemberJoin(ctx, join(`n${i}`));
    expect(alerts).toEqual(['joinBurst']);
  });

  it('alerte publiée dans le salon configuré', async () => {
    const { ctx, gw } = makeCtx();
    await cfg(ctx, { alertChannelId: '20001', joinBurst: { count: 3, windowSec: 30 } });
    for (let i = 0; i < 3; i++) await security.onMemberJoin(ctx, join(`n${i}`));
    expect(gw.callsTo('sendMessage').length).toBeGreaterThanOrEqual(1);
  });
});

describe('autres signaux', () => {
  it('permissions sensibles et vague de mentions', async () => {
    const { ctx, alerts } = makeCtx();
    await cfg(ctx, {});
    await security.onPermissionChange(ctx, { roleId: 'r', roleName: 'Membre', gained: ['SendMessages'] });
    await security.onPermissionChange(ctx, { roleId: 'r', roleName: 'Membre', gained: ['Administrator'] });
    await security.onMentionWave(ctx, { userId: 'u', mentionCount: 3, channelId: 'c' });
    await security.onMentionWave(ctx, { userId: 'u', mentionCount: 40, channelId: 'c' });
    expect(alerts).toEqual(['permissionChange', 'mentionWave']);
  });

  it('création massive de salons', async () => {
    const { ctx, alerts } = makeCtx();
    await cfg(ctx, { channelCreateBurst: { count: 3, windowSec: 60 } });
    for (let i = 0; i < 3; i++) await security.onChannelCreate(ctx, `c${i}`);
    expect(alerts).toEqual(['channelBurst']);
  });
});

describe('verrouillage d’urgence', () => {
  it('verrouille les salons non exemptés puis restaure l’état exact de chacun', async () => {
    const { ctx, gw } = makeCtx();
    await cfg(ctx, { lockdownExemptChannelIds: ['20003'] });
    gw.sendStates.set('20001', 'allow'); // explicitement autorisé
    gw.locked.add('20002'); // déjà verrouillé avant la crise
    await security.lockdown(ctx, admin);
    expect(await security.getProtectionLevel(ctx)).toBe('lockdown');
    expect(await gw.getChannelSendState('20001')).toBe('deny');
    expect(await gw.getChannelSendState('20003')).toBe('neutral'); // exempté
    expect(gw.callsTo('setChannelSendState').map((c) => c.args[0])).not.toContain('20004'); // vocal ignoré
    await security.liftLockdown(ctx, admin);
    expect(await gw.getChannelSendState('20001')).toBe('allow');
    expect(await gw.getChannelSendState('20002')).toBe('deny'); // reste verrouillé comme avant
    expect(await gw.getChannelSendState('20003')).toBe('neutral');
    expect(await security.getProtectionLevel(ctx)).toBe('normal');
    expect((await db.prisma.protectionState.findUniqueOrThrow({ where: { guildId: 'g1' } })).lockdown).toBeNull();
  });

  it('refuse sans security.lockdown, double verrouillage et levée sans verrouillage', async () => {
    const mod = makeCtx(['security.read', 'security.write']);
    await expect(security.lockdown(mod.ctx, admin)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(security.setProtectionLevel(mod.ctx, admin, 'lockdown')).rejects.toBeInstanceOf(ForbiddenError);
    const { ctx } = makeCtx();
    await expect(security.liftLockdown(ctx, admin)).rejects.toBeInstanceOf(ValidationError);
    await security.lockdown(ctx, admin);
    await expect(security.lockdown(ctx, admin)).rejects.toBeInstanceOf(ValidationError);
  });

  it('un échec sur un salon n’empêche pas les autres et reste restaurable', async () => {
    const { ctx, gw } = makeCtx();
    gw.failNext('setChannelSendState');
    await security.lockdown(ctx, admin);
    await security.liftLockdown(ctx, admin);
    expect(await security.getProtectionLevel(ctx)).toBe('normal');
  });
});
