import { describe, expect, it } from 'vitest';
import { HierarchyError, NotFoundError } from '../../src/errors';
import { assertCanActOn } from '../../src/guards/targetGuard';
import { FakeGateway } from '../../src/testing/FakeGateway';

function setup() {
  const gw = new FakeGateway({
    ownerId: 'owner',
    botId: 'bot',
    roles: [
      { id: 'r-admin', name: 'Admin', position: 10 },
      { id: 'r-mod', name: 'Mod', position: 5 },
      { id: 'r-member', name: 'Membre', position: 1 },
      { id: 'r-bot', name: 'Bot', position: 8 },
    ],
    members: [
      { id: 'owner', roleIds: ['r-admin'] },
      { id: 'bot', roleIds: ['r-bot'], isBot: true },
      { id: 'admin', roleIds: ['r-admin'] },
      { id: 'mod', roleIds: ['r-mod'] },
      { id: 'mod2', roleIds: ['r-mod'] },
      { id: 'user', roleIds: ['r-member'] },
    ],
  });
  return gw;
}

describe('assertCanActOn', () => {
  it('autorise une cible de rang inférieur à l’acteur et au bot', async () => {
    await expect(assertCanActOn(setup(), 'mod', 'user')).resolves.toBeUndefined();
  });

  it('refuse une cible plus haute', async () => {
    await expect(assertCanActOn(setup(), 'mod', 'admin')).rejects.toBeInstanceOf(HierarchyError);
  });

  it('refuse une cible de rang égal', async () => {
    await expect(assertCanActOn(setup(), 'mod', 'mod2')).rejects.toBeInstanceOf(HierarchyError);
  });

  it('refuse le propriétaire, le bot et soi-même', async () => {
    const gw = setup();
    await expect(assertCanActOn(gw, 'admin', 'owner')).rejects.toBeInstanceOf(HierarchyError);
    await expect(assertCanActOn(gw, 'admin', 'bot')).rejects.toBeInstanceOf(HierarchyError);
    await expect(assertCanActOn(gw, 'mod', 'mod')).rejects.toBeInstanceOf(HierarchyError);
  });

  it('refuse une cible plus haute que le bot même si plus basse que l’acteur', async () => {
    const gw = new FakeGateway({
      ownerId: 'owner',
      botId: 'bot',
      roles: [
        { id: 'r-top', name: 'Top', position: 10 },
        { id: 'r-mid', name: 'Mid', position: 6 },
        { id: 'r-bot', name: 'Bot', position: 4 },
      ],
      members: [
        { id: 'owner', roleIds: ['r-top'] },
        { id: 'bot', roleIds: ['r-bot'], isBot: true },
        { id: 'boss', roleIds: ['r-top'] },
        { id: 'target', roleIds: ['r-mid'] },
      ],
    });
    await expect(assertCanActOn(gw, 'boss', 'target')).rejects.toBeInstanceOf(HierarchyError);
  });

  it('le propriétaire peut agir sur un membre sous le bot', async () => {
    await expect(assertCanActOn(setup(), 'owner', 'user')).resolves.toBeUndefined();
  });

  it('signale un membre absent', async () => {
    await expect(assertCanActOn(setup(), 'mod', 'ghost')).rejects.toBeInstanceOf(NotFoundError);
  });
});
