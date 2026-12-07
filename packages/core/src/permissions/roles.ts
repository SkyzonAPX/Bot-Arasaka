import { ALL_PERMISSIONS, type PermissionKey } from './keys';

export const INTERNAL_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'MOD_LEAD',
  'MODERATOR',
  'SUPPORT',
  'READER',
] as const;

export type InternalRoleName = (typeof INTERNAL_ROLES)[number];

export const ROLE_LABELS: Record<InternalRoleName, string> = {
  SUPER_ADMIN: 'Super Administrateur',
  ADMIN: 'Administrateur',
  MOD_LEAD: 'Responsable modération',
  MODERATOR: 'Modérateur',
  SUPPORT: 'Support',
  READER: 'Lecteur',
};

/** Rang hiérarchique : un rôle ne peut gérer que les rôles de rang strictement inférieur. */
export const ROLE_RANK: Record<InternalRoleName, number> = {
  SUPER_ADMIN: 100,
  ADMIN: 80,
  MOD_LEAD: 60,
  MODERATOR: 40,
  SUPPORT: 20,
  READER: 10,
};

const READER: PermissionKey[] = [
  'member.view',
  'sanction.view',
  'automod.read',
  'security.read',
  'log.read',
  'ticket.read',
  'config.read',
];

const MODERATOR: PermissionKey[] = [
  ...READER,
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

export const DEFAULT_ROLES: Record<InternalRoleName, ReadonlySet<PermissionKey>> = {
  SUPER_ADMIN: new Set(ALL_PERMISSIONS),
  ADMIN: new Set(ALL_PERMISSIONS),
  MOD_LEAD: new Set(MOD_LEAD),
  MODERATOR: new Set(MODERATOR),
  SUPPORT: new Set(SUPPORT),
  READER: new Set(READER),
};
