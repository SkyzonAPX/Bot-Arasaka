export const ALL_PERMISSIONS = [
  'member.view',
  'member.note',
  'member.role',
  'member.nickname',
  'member.dm',
  'member.warn',
  'member.timeout',
  'member.kick',
  'member.ban',
  'member.unban',
  'sanction.view',
  'sanction.revert',
  'message.purge',
  'channel.manage',
  'role.manage',
  'automod.read',
  'automod.write',
  'security.read',
  'security.write',
  'security.lockdown',
  'log.read',
  'log.export',
  'ticket.read',
  'ticket.manage',
  'config.read',
  'config.write',
  'access.manage',
  'messages.manage',
  'bot.settings',
  'member.tags',
  'member.profile',
  'activity.read',
  'activity.export',
  'audit.read',
  'audit.export',
  'audit.settings',
  'staff.stats',
  'command.manage',
  'command.script',
] as const;

export type PermissionKey = (typeof ALL_PERMISSIONS)[number];

const KNOWN = new Set<string>(ALL_PERMISSIONS);

export function isPermissionKey(value: string): value is PermissionKey {
  return KNOWN.has(value);
}
