import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/actor';
import type { ServiceContext } from '../../src/context';
import { ValidationError } from '../../src/errors';
import { EventBus } from '../../src/events/bus';
import { createLogger } from '../../src/logger';
import { DEFAULT_ROLES, type PermissionKey } from '../../src/permissions';
import { globalSearch } from '../../src/services/globalSearch';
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

async function seed() {
  await db.prisma.sanction.create({ data: { guildId: 'g1', caseNumber: 12, type: 'WARN', status: 'DONE', targetId: '111111111111111111', moderatorId: 'm', source: 'dashboard', reason: 'Spam de liens' } });
  await db.prisma.sanction.create({ data: { guildId: 'g2', caseNumber: 12, type: 'BAN', status: 'DONE', targetId: '222', moderatorId: 'm', source: 'dashboard' } });
  const cat = await db.prisma.ticketCategory.create({ data: { guildId: 'g1', name: 'Support' } });
  await db.prisma.ticket.create({ data: { guildId: 'g1', number: 12, categoryId: cat.id, openerId: 'u', subject: 'Problème de paiement' } });
}

describe('globalSearch', () => {
  it('trouve par numéro (avec #) sanctions et tickets du serveur uniquement', async () => {
    await seed();
    const hits = await globalSearch(makeCtx(), actor, '#12');
    expect(hits.map((h) => h.kind).sort()).toEqual(['sanction', 'ticket']);
    expect(hits.find((h) => h.kind === 'sanction')?.href).toBe('/members/111111111111111111');
  });
  it('trouve par motif, sujet et identifiant de membre', async () => {
    await seed();
    expect((await globalSearch(makeCtx(), actor, 'spam'))[0]?.kind).toBe('sanction');
    expect((await globalSearch(makeCtx(), actor, 'paiement'))[0]?.kind).toBe('ticket');
    expect((await globalSearch(makeCtx(), actor, '111111111111111111'))).toHaveLength(1);
  });
  it('ne renvoie que ce que les permissions autorisent', async () => {
    await seed();
    expect(await globalSearch(makeCtx(new Set()), actor, '12')).toEqual([]);
    const onlyTickets = await globalSearch(makeCtx(new Set<PermissionKey>(['ticket.read'])), actor, '12');
    expect(onlyTickets.map((h) => h.kind)).toEqual(['ticket']);
  });
  it('refuse une requête vide', async () => {
    await expect(globalSearch(makeCtx(), actor, '  ')).rejects.toThrow(ValidationError);
  });
});
