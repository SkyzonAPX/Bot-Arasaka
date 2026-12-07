import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import * as bulk from '../../src/services/bulk';
import { resetDmLimiter } from '../../src/services/moderation';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
const clock = { now: new Date('2026-03-01T12:00:00Z') };
beforeEach(async () => {
  await db.reset();
  resetDmLimiter();
  clock.now = new Date('2026-03-01T12:00:00Z');
});

const actor: Actor = { source: 'dashboard', discordUserId: 'mod' };

function makeCtx(grants: readonly PermissionKey[] = ALL_PERMISSIONS) {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [
      { id: 'r-bot', name: 'Bot', position: 50 },
      { id: 'r-high', name: 'Haut', position: 30 },
      { id: 'r-mod', name: 'Mod', position: 20 },
      { id: 'r-member', name: 'Membre', position: 1 },
    ],
    members: [
      { id: 'owner' },
      { id: 'bot', roleIds: ['r-bot'], isBot: true },
      { id: 'mod', roleIds: ['r-mod'] },
      { id: 'high', roleIds: ['r-high'] },
      ...Array.from({ length: 30 }, (_, i) => ({ id: `u${i}`, roleIds: ['r-member'] })),
    ],
  });
  const ctx: ServiceContext = {
    prisma: db.prisma,
    gateway: gw,
    bus: new EventBus(),
    logger: createLogger('silent'),
    guildId: 'g1',
    ownerIds: [],
    now: () => new Date(clock.now),
    grantsFor: () => Promise.resolve(new Set(grants)),
  };
  return { ctx, gw };
}

const warnInput = (targetIds: string[]) => ({ action: 'warn' as const, targetIds, params: { reason: 'x' } });

describe('prepareBulk', () => {
  it('refuse plus de 25 cibles, zéro cible, et paramètres manquants', async () => {
    const { ctx } = makeCtx();
    const many = Array.from({ length: 26 }, (_, i) => `u${i}`);
    await expect(bulk.prepareBulk(ctx, actor, warnInput(many))).rejects.toBeInstanceOf(ValidationError);
    await expect(bulk.prepareBulk(ctx, actor, warnInput([]))).rejects.toBeInstanceOf(ValidationError);
    await expect(bulk.prepareBulk(ctx, actor, { action: 'kick', targetIds: ['u1'] })).rejects.toBeInstanceOf(ValidationError);
  });

  it('exige la permission de l’action, prévisualise la hiérarchie et n’a aucun effet', async () => {
    const denied = makeCtx(['member.view']);
    await expect(
      bulk.prepareBulk(denied.ctx, actor, { action: 'kick', targetIds: ['u1'], params: { reason: 'x' } }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    const { ctx, gw } = makeCtx();
    const res = await bulk.prepareBulk(ctx, actor, { action: 'kick', targetIds: ['u1', 'high'], params: { reason: 'x' } });
    expect(res.preview.find((p) => p.targetId === 'u1')?.allowed).toBe(true);
    expect(res.preview.find((p) => p.targetId === 'high')?.allowed).toBe(false);
    expect(gw.callsTo('kickMember')).toHaveLength(0);
  });
});

describe('executeBulk', () => {
  it('applique la hiérarchie par cible sans interrompre les autres', async () => {
    const { ctx, gw } = makeCtx();
    const { token } = await bulk.prepareBulk(ctx, actor, { action: 'kick', targetIds: ['u1', 'high', 'u2'], params: { reason: 'raid' } });
    const res = await bulk.executeBulk(ctx, actor, token);
    expect(res.succeeded).toBe(2);
    expect(res.failed).toBe(1);
    expect(res.results.find((r) => r.targetId === 'high')?.ok).toBe(false);
    expect(gw.callsTo('kickMember')).toHaveLength(2);
  });

  it('un jeton rejoué est refusé', async () => {
    const { ctx } = makeCtx();
    const { token } = await bulk.prepareBulk(ctx, actor, warnInput(['u1']));
    await bulk.executeBulk(ctx, actor, token);
    await expect(bulk.executeBulk(ctx, actor, token)).rejects.toBeInstanceOf(ValidationError);
    expect(await db.prisma.sanction.count()).toBe(1);
  });

  it('un jeton expiré est refusé', async () => {
    const { ctx } = makeCtx();
    const { token } = await bulk.prepareBulk(ctx, actor, warnInput(['u1']));
    clock.now = new Date(clock.now.getTime() + 5 * 60 * 1000 + 1000);
    await expect(bulk.executeBulk(ctx, actor, token)).rejects.toBeInstanceOf(ValidationError);
    expect(await db.prisma.sanction.count()).toBe(0);
  });

  it('un jeton d’un autre acteur est refusé et reste utilisable par son propriétaire', async () => {
    const { ctx } = makeCtx();
    const { token } = await bulk.prepareBulk(ctx, actor, warnInput(['u1']));
    await expect(bulk.executeBulk(ctx, { source: 'dashboard', discordUserId: 'intruder' }, token)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await bulk.executeBulk(ctx, actor, token)).succeeded).toBe(1);
  });

  it('jeton inconnu refusé ; deux exécutions concurrentes → une seule réussit', async () => {
    const { ctx } = makeCtx();
    await expect(bulk.executeBulk(ctx, actor, 'nope')).rejects.toBeInstanceOf(ValidationError);
    const { token } = await bulk.prepareBulk(ctx, actor, warnInput(['u1']));
    const settled = await Promise.allSettled([bulk.executeBulk(ctx, actor, token), bulk.executeBulk(ctx, actor, token)]);
    expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
    expect(await db.prisma.sanction.count()).toBe(1);
  });
});

describe('actions groupées étendues', () => {
  it('tag.add applique la hiérarchie par cible et renvoie les conséquences', async () => {
    const { ctx } = makeCtx();
    const prep = await bulk.prepareBulk(ctx, actor, { action: 'tag.add', targetIds: ['u1', 'high'], params: { tag: 'suivi' } });
    expect(prep.consequences).toMatch(/étiquette/);
    expect(prep.preview.find((p) => p.targetId === 'high')?.allowed).toBe(false);
    const res = await bulk.executeBulk(ctx, actor, prep.token);
    expect(res.succeeded).toBe(1);
    expect((await db.prisma.memberTag.findMany()).map((t) => t.userId)).toEqual(['u1']);
  });
  it('note.add et tag.remove', async () => {
    const { ctx } = makeCtx();
    const n = await bulk.prepareBulk(ctx, actor, { action: 'note.add', targetIds: ['u1', 'u2'], params: { content: 'à suivre' } });
    expect((await bulk.executeBulk(ctx, actor, n.token)).succeeded).toBe(2);
    expect(await db.prisma.staffNote.count()).toBe(2);
    await db.prisma.memberTag.create({ data: { guildId: 'g1', userId: 'u1', tag: 'suivi', createdBy: 'mod' } });
    const t = await bulk.prepareBulk(ctx, actor, { action: 'tag.remove', targetIds: ['u1'], params: { tag: 'suivi' } });
    expect((await bulk.executeBulk(ctx, actor, t.token)).succeeded).toBe(1);
  });
  it('exige les permissions member.tags / member.note et des paramètres valides', async () => {
    const { ctx } = makeCtx(['member.view']);
    await expect(bulk.prepareBulk(ctx, actor, { action: 'tag.add', targetIds: ['u1'], params: { tag: 'x' } })).rejects.toThrow(ForbiddenError);
    const { ctx: full } = makeCtx();
    await expect(bulk.prepareBulk(full, actor, { action: 'tag.add', targetIds: ['u1'], params: {} })).rejects.toThrow(ValidationError);
    await expect(bulk.prepareBulk(full, actor, { action: 'note.add', targetIds: ['u1'], params: {} })).rejects.toThrow(ValidationError);
  });
  it('consequences décrit toujours l’effet', async () => {
    const { ctx } = makeCtx();
    const p = await bulk.prepareBulk(ctx, actor, warnInput(['u1', 'u2']));
    expect(p.consequences).toContain('2 membres');
  });
});
