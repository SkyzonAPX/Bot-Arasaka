import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ForbiddenError, NotFoundError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, ALL_PERMISSIONS, type PermissionKey } from '../../src/permissions';
import { audit } from '../../src/services/audit';
import { exportAudit, getAuditEntry, searchAudit } from '../../src/services/auditLogs';
import { FakeGateway } from '../../src/testing/FakeGateway';
import { createTestDb } from '../../src/testing/testDb';

const db = await createTestDb();
afterAll(() => db.close());
beforeEach(() => db.reset());

const lead: Actor = { source: 'dashboard', discordUserId: 'lead' };
const t = (m: number) => new Date(Date.UTC(2026, 5, 1, 12, m));
function makeCtx(grants: ReadonlySet<PermissionKey> = DEFAULT_ROLES.MOD_LEAD): ServiceContext {
  return {
    prisma: db.prisma, gateway: new FakeGateway({ ownerId: 'o', botId: 'b', roles: [], members: [] }), bus: new EventBus(),
    logger: createLogger('silent'), guildId: 'g1', ownerIds: [], now: () => t(59), grantsFor: () => Promise.resolve(new Set(grants)),
  };
}
const row = (o: Partial<{ actorId: string; targetId: string; action: string; source: string; outcome: string; createdAt: Date; correlationId: string; reason: string; ip: string }>) =>
  db.prisma.auditLog.create({ data: { guildId: 'g1', actorId: 'lead', source: 'dashboard', action: 'moderation.warn', createdAt: t(1), ...o } });

describe('searchAudit', () => {
  it('filtre par acteur, cible, type, origine, résultat, période et identifiant', async () => {
    const a = await row({ actorId: 'a', targetId: 'x', action: 'moderation.ban', createdAt: t(1) });
    await row({ actorId: 'b', targetId: 'y', action: 'moderation.warn', source: 'automod', outcome: 'failed', createdAt: t(10) });
    const ids = async (f: Parameters<typeof searchAudit>[2]) => (await searchAudit(makeCtx(), lead, f)).items.map((i) => i.actorId);
    expect(await ids({ actorId: 'a' })).toEqual(['a']);
    expect(await ids({ targetId: 'y' })).toEqual(['b']);
    expect(await ids({ action: 'moderation.ban' })).toEqual(['a']);
    expect(await ids({ origin: 'automod' })).toEqual(['b']);
    expect(await ids({ outcome: 'failed' })).toEqual(['b']);
    expect(await ids({ from: t(5) })).toEqual(['b']);
    expect(await ids({ q: a.id })).toEqual(['a']);
    expect((await searchAudit(makeCtx(), lead, { q: 'moderation.ban' })).items[0]?.code).toBe('BAN');
  });
  it('un MODERATOR ne voit que ses propres actions', async () => {
    await row({ actorId: 'lead' });
    await row({ actorId: 'other' });
    const r = await searchAudit(makeCtx(DEFAULT_ROLES.MODERATOR), lead, {});
    expect(r.items.map((i) => i.actorId)).toEqual(['lead']);
  });
  it('refuse sans audit.read', async () => {
    await expect(searchAudit(makeCtx(DEFAULT_ROLES.READER), lead, {})).rejects.toThrow(ForbiddenError);
  });
  it('masque ip et userAgent sans audit.settings', async () => {
    await row({ ip: '1.2.3.4' });
    expect((await searchAudit(makeCtx(), lead, {})).items[0]).not.toHaveProperty('ip');
    expect((await searchAudit(makeCtx(new Set(ALL_PERMISSIONS)), lead, {})).items[0]?.ip).toBe('1.2.3.4');
  });
  it('pagine par curseur sans doublon (entrées simultanées)', async () => {
    for (let i = 0; i < 7; i++) await row({ createdAt: t(1) });
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const p = await searchAudit(makeCtx(), lead, { limit: 3, cursor });
      seen.push(...p.items.map((i) => i.id));
      cursor = p.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });
  it('relie les actions d’une même commande par correlationId', async () => {
    const actor: Actor = { ...lead, correlationId: 'cmd-1', commandId: 'cmd-1' };
    await audit(makeCtx(), { actor, action: 'moderation.ban', targetId: 'x' });
    await audit(makeCtx(), { actor, action: 'sanction.create', targetId: 'x' });
    expect((await searchAudit(makeCtx(), lead, { correlationId: 'cmd-1' })).items).toHaveLength(2);
  });
});

describe('getAuditEntry et exportAudit', () => {
  it('getAuditEntry renvoie l’entrée et refuse une entrée inconnue', async () => {
    const r = await row({});
    expect((await getAuditEntry(makeCtx(), lead, r.id)).id).toBe(r.id);
    await expect(getAuditEntry(makeCtx(), lead, 'nope')).rejects.toThrow(NotFoundError);
  });
  it('l’export exige audit.export, est journalisé et neutralise les formules', async () => {
    await row({ reason: '=HYPERLINK("x")' });
    await expect(exportAudit(makeCtx(DEFAULT_ROLES.MODERATOR), lead, {}, 'csv')).rejects.toThrow(ForbiddenError);
    const csv = await exportAudit(makeCtx(), lead, {}, 'csv');
    expect(csv.body).toContain(`"'=HYPERLINK(""x"")"`);
    const json = await exportAudit(makeCtx(), lead, { action: 'moderation.warn' }, 'json');
    expect(JSON.parse(json.body)).toHaveLength(1);
    expect(await db.prisma.auditLog.count({ where: { action: 'audit.export' } })).toBe(2);
  });
});
