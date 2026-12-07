import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLES,
  INTERNAL_ROLES,
  can,
  resolveGrants,
  type InternalRoleName,
  type PermissionKey,
} from '../../src/permissions';

const READ_ONLY: PermissionKey[] = [
  'member.view',
  'sanction.view',
  'automod.read',
  'security.read',
  'log.read',
  'ticket.read',
  'config.read',
];

const MODERATOR: PermissionKey[] = [
  ...READ_ONLY,
  'member.note',
  'member.nickname',
  'member.dm',
  'member.warn',
  'member.timeout',
  'member.kick',
  'message.purge',
  'member.tags',
  'activity.read',
  'audit.read',
];

const MOD_LEAD: PermissionKey[] = [
  ...MODERATOR,
  'member.role',
  'member.ban',
  'member.unban',
  'sanction.revert',
  'channel.manage',
  'log.export',
  'automod.write',
  'ticket.manage',
  'member.profile',
  'staff.stats',
  'activity.export',
  'audit.export',
];

const SUPPORT: PermissionKey[] = [
  'member.view',
  'member.note',
  'member.dm',
  'sanction.view',
  'ticket.read',
  'ticket.manage',
];

const EXPECTED: Record<InternalRoleName, ReadonlySet<PermissionKey>> = {
  SUPER_ADMIN: new Set(ALL_PERMISSIONS),
  ADMIN: new Set(ALL_PERMISSIONS),
  MOD_LEAD: new Set(MOD_LEAD),
  MODERATOR: new Set(MODERATOR),
  SUPPORT: new Set(SUPPORT),
  READER: new Set(READ_ONLY),
};

describe('matrice rôle × permission', () => {
  for (const role of INTERNAL_ROLES) {
    for (const key of ALL_PERMISSIONS) {
      const expected = EXPECTED[role].has(key);
      it(`${role} ${expected ? 'peut' : 'ne peut pas'} ${key}`, () => {
        expect(can(DEFAULT_ROLES[role], key)).toBe(expected);
      });
    }
  }
});

describe('invariants', () => {
  it('le Lecteur ne possède que des permissions de lecture', () => {
    for (const key of DEFAULT_ROLES.READER) {
      expect(key).toMatch(/\.(view|read)$/);
    }
  });

  it('le Modérateur ne peut ni bannir ni écrire la configuration', () => {
    const grants = resolveGrants('MODERATOR');
    expect(can(grants, 'member.ban')).toBe(false);
    expect(can(grants, 'config.write')).toBe(false);
  });

  it('deny l’emporte sur grant', () => {
    const grants = resolveGrants('MODERATOR', { grant: ['member.ban'], deny: ['member.ban'] });
    expect(can(grants, 'member.ban')).toBe(false);
  });

  it('grant ajoute une permission au rôle', () => {
    expect(can(resolveGrants('SUPPORT', { grant: ['member.warn'], deny: [] }), 'member.warn')).toBe(true);
  });

  it('deny retire une permission du rôle', () => {
    expect(can(resolveGrants('MODERATOR', { grant: [], deny: ['member.kick'] }), 'member.kick')).toBe(false);
  });

  it('le Super Administrateur ne peut pas être restreint', () => {
    const grants = resolveGrants('SUPER_ADMIN', { grant: [], deny: ['config.write'] });
    expect(can(grants, 'config.write')).toBe(true);
  });

  it('une clé inconnue est refusée', () => {
    expect(can(resolveGrants('SUPER_ADMIN'), 'nope.nothing' as PermissionKey)).toBe(false);
  });
});
