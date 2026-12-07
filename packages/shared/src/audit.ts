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
  'note.add': 'NOTE_ADD',
  'note.remove': 'NOTE_REMOVE',
  'sanction.warn': 'WARN',
  'sanction.timeout': 'TIMEOUT',
  'sanction.kick': 'KICK',
  'sanction.ban': 'BAN',
  'sanction.unban': 'UNBAN',
  'sanction.revert': 'SANCTION_REVERT',
  'case.assign': 'CASE_ASSIGN',
  'sensitive.read': 'SENSITIVE_READ',
  'privacy.erase': 'DATA_ERASURE',
  'permission.denied': 'PERMISSION_DENIED',
};

export function auditCode(action: string): string {
  return AUDIT_ACTION_CODES[action] ?? action.toUpperCase().replaceAll(/[^A-Z0-9]+/g, '_');
}
