'use client';

import useSWR, { type SWRConfiguration } from 'swr';
import { apiFetch } from './api';

export function useApi<T>(key: string | null, config?: SWRConfiguration<T, Error>) {
  return useSWR<T, Error>(key, (url: string) => apiFetch<T>(url), config);
}

export function useRoleNames(): Record<string, string> {
  const { data } = useApi<{ roles: { id: string; name: string }[] }>('/api/v1/discord/roles', { revalidateOnFocus: false });
  return Object.fromEntries((data?.roles ?? []).map((r) => [r.id, r.name]));
}
