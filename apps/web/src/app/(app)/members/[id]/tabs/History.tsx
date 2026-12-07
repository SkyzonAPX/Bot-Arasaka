'use client';

import { useState } from 'react';
import useSWRInfinite from 'swr/infinite';
import { Timeline } from '@/components/Timeline';
import { EMPTY_TIMELINE, TimelineFilters, type TimelineFilterState } from '@/components/TimelineFilters';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { ActivitySummary, CursorPage, TimelineCategory, TimelineItem } from '@/lib/types';

/** Chronologie complète : filtres par type, période et recherche ; deux présentations. */
export function History({ userId, allowed }: { userId: string; allowed: TimelineCategory[] }) {
  const { data: summary } = useApi<ActivitySummary>(`/api/v1/members/${userId}/activity`);
  const observedSince = summary?.observedSince ?? null;
  const [f, setF] = useState<TimelineFilterState>({ ...EMPTY_TIMELINE, categories: [] });
  const params = new URLSearchParams({ limit: '30' });
  if (f.categories.length) params.set('categories', f.categories.join(','));
  if (f.from) params.set('from', new Date(`${f.from}T00:00:00`).toISOString());
  if (f.to) params.set('to', new Date(`${f.to}T23:59:59`).toISOString());
  if (f.search.trim()) params.set('search', f.search.trim());
  const { data, size, setSize, isLoading, isValidating } = useSWRInfinite<CursorPage<TimelineItem>>(
    (index, prev: CursorPage<TimelineItem> | null) => {
      if (prev && !prev.nextCursor) return null;
      const p = new URLSearchParams(params);
      if (prev?.nextCursor) p.set('cursor', prev.nextCursor);
      return `/api/v1/members/${userId}/timeline?${p}`;
    },
    (url: string) => apiFetch<CursorPage<TimelineItem>>(url),
  );
  const items = data?.flatMap((p) => p.items) ?? [];
  const more = data?.at(-1)?.nextCursor;
  return (
    <div className="space-y-4">
      <TimelineFilters value={f} onChange={setF} allowed={allowed} />
      {isLoading ? <Skeleton className="h-48 w-full" /> : <Timeline items={items} view={f.view} observedSince={observedSince} />}
      {more && <Button variant="secondary" disabled={isValidating} onClick={() => void setSize(size + 1)}>{isValidating ? 'Chargement…' : 'Charger plus'}</Button>}
    </div>
  );
}
