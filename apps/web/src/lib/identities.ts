'use client';

import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';

export interface Identity { userId: string; username: string; displayName: string | null; avatar: string | null }

/**
 * Résout des identifiants Discord en noms/avatars via GET /members/lookup (permission member.view).
 * Sans permission ou pour un identifiant inconnu, l'appelant retombe sur l'identifiant brut.
 */
export function useIdentities(ids: (string | null | undefined)[]): Record<string, Identity> {
  const { can } = useAuth();
  const unique = [...new Set(ids.filter((i): i is string => !!i && /^\d{5,25}$/.test(i)))].sort().slice(0, 100);
  const key = can('member.view') && unique.length > 0 ? `/api/v1/members/lookup?ids=${unique.join(',')}` : null;
  const { data } = useApi<{ members: Identity[] }>(key, { revalidateOnFocus: false, keepPreviousData: true });
  return Object.fromEntries((data?.members ?? []).map((m) => [m.userId, m]));
}

export const identityName = (map: Record<string, Identity>, id: string | null | undefined): string | null => {
  const m = id ? map[id] : undefined;
  return m ? (m.displayName ?? m.username) : null;
};
