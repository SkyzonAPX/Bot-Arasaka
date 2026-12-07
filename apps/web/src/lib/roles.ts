export const INTERNAL_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MOD_LEAD', 'MODERATOR', 'SUPPORT', 'READER'] as const;
export type InternalRole = (typeof INTERNAL_ROLES)[number];

export const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super Administrateur',
  ADMIN: 'Administrateur',
  MOD_LEAD: 'Responsable modération',
  MODERATOR: 'Modérateur',
  SUPPORT: 'Support',
  READER: 'Lecteur',
};

export const ROLE_RANK: Record<string, number> = { SUPER_ADMIN: 100, ADMIN: 80, MOD_LEAD: 60, MODERATOR: 40, SUPPORT: 20, READER: 10 };

/** Rôles que l'utilisateur peut attribuer : strictement inférieurs au sien (le serveur revérifie). */
export function assignableRoles(myRole: string | null): InternalRole[] {
  const mine = myRole ? (ROLE_RANK[myRole] ?? 0) : 0;
  return INTERNAL_ROLES.filter((r) => (ROLE_RANK[r] ?? 0) < mine);
}
