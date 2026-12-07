/** Codes d'action normalisés exposés par l'API, les exports et les commandes (l'action interne reste dans `action`). */
export const AUDIT_ACTION_CODES: Record<string, string> = {
  'member.nickname': 'NICKNAME_CHANGE',
  'member.role.add': 'ROLE_ADD',
  'member.role.remove': 'ROLE_REMOVE',
  'member.roles.replace': 'ROLE_REPLACE',
  'member.tag.add': 'TAG_ADD',
  'member.tag.remove': 'TAG_REMOVE',
  'member.category': 'CATEGORY_CHANGE',
  'member.trust': 'TRUST_CHANGE',
  'member.watch': 'WATCH_CHANGE',
  'moderation.warn': 'WARN',
  'moderation.timeout': 'TIMEOUT',
  'moderation.untimeout': 'TIMEOUT_REMOVE',
  'moderation.kick': 'KICK',
  'moderation.ban': 'BAN',
  'moderation.unban': 'UNBAN',
  'moderation.softban': 'SOFTBAN',
  'moderation.nickname': 'NICKNAME_CHANGE',
  'moderation.role.add': 'ROLE_ADD',
  'moderation.role.remove': 'ROLE_REMOVE',
  'moderation.purge': 'PURGE',
  'moderation.dm': 'DIRECT_MESSAGE',
  'sanction.revert': 'SANCTION_REVERT',
  'member.note.add': 'NOTE_ADD',
  'member.note.delete': 'NOTE_REMOVE',
  'case.assign': 'CASE_ASSIGN',
  'sensitive.read': 'SENSITIVE_READ',
  'privacy.erase': 'DATA_ERASURE',
  'permission.denied': 'PERMISSION_DENIED',
};

export function auditCode(action: string): string {
  return AUDIT_ACTION_CODES[action] ?? action.toUpperCase().replaceAll(/[^A-Z0-9]+/g, '_');
}

export const AUDIT_ORIGINS = ['dashboard', 'discord', 'automod', 'system', 'external'] as const;
export type AuditOrigin = (typeof AUDIT_ORIGINS)[number];
