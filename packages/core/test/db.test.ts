import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { nextCaseNumber } from '../src/db';
import { createTestDb } from '../src/testing/testDb';

const db = await createTestDb();

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.reset();
});

async function newSanction(guildId: string, targetId: string) {
  return db.prisma.$transaction(async (tx) => {
    const caseNumber = await nextCaseNumber(tx, guildId);
    return tx.sanction.create({
      data: {
        guildId,
        caseNumber,
        type: 'WARN',
        status: 'ACTIVE',
        targetId,
        moderatorId: 'mod-1',
        reason: 'test',
        source: 'dashboard',
      },
    });
  });
}

describe('numéro de cas séquentiel par guilde', () => {
  it('attribue 1 puis 2 dans la même guilde', async () => {
    const a = await newSanction('guild-a', 'u1');
    const b = await newSanction('guild-a', 'u2');
    expect([a.caseNumber, b.caseNumber]).toEqual([1, 2]);
  });

  it('repart de 1 dans une autre guilde', async () => {
    await newSanction('guild-a', 'u1');
    const other = await newSanction('guild-b', 'u1');
    expect(other.caseNumber).toBe(1);
  });

  it('reste unique sous création concurrente', async () => {
    const created = await Promise.all(
      Array.from({ length: 8 }, (_, i) => newSanction('guild-c', `u${i}`)),
    );
    const numbers = created.map((s) => s.caseNumber).sort((x, y) => x - y);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('journal d’audit', () => {
  it('enregistre acteur, source, avant et après', async () => {
    await db.prisma.auditLog.create({
      data: {
        guildId: 'guild-a',
        actorId: 'mod-1',
        source: 'dashboard',
        action: 'member.ban',
        targetId: 'u1',
        before: { roles: ['a'] },
        after: { roles: [] },
      },
    });
    const row = await db.prisma.auditLog.findFirstOrThrow({ where: { guildId: 'guild-a' } });
    expect(row.actorId).toBe('mod-1');
    expect(row.source).toBe('dashboard');
    expect(row.outcome).toBe('success');
    expect(row.before).toEqual({ roles: ['a'] });
    expect(row.after).toEqual({ roles: [] });
  });
});
