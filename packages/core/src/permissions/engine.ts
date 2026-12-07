import type { PermissionKey } from './keys';
import { DEFAULT_ROLES, type InternalRoleName } from './roles';

export interface PermissionOverrides {
  grant: readonly PermissionKey[];
  deny: readonly PermissionKey[];
}

export function can(grants: ReadonlySet<PermissionKey>, key: PermissionKey): boolean {
  return grants.has(key);
}

/** Calcule les droits effectifs : rôle de base + grant − deny (deny l'emporte). Le Super Administrateur n'est pas restreignable. */
export function resolveGrants(
  role: InternalRoleName,
  overrides?: PermissionOverrides,
): Set<PermissionKey> {
  const grants = new Set(DEFAULT_ROLES[role]);
  if (!overrides) return grants;
  for (const key of overrides.grant) grants.add(key);
  if (role !== 'SUPER_ADMIN') {
    for (const key of overrides.deny) grants.delete(key);
  }
  return grants;
}
