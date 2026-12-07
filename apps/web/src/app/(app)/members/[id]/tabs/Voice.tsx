'use client';

import { Mic } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate, formatDuration } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Session { id: string; channelId: string; startedAt: string; endedAt: string | null; durationSec: number | null; origin: string }

export function Voice({ userId, channelNames }: { userId: string; channelNames: Record<string, string> }) {
  const { data } = useApi<{ items: Session[]; nextBefore: string | null }>(`/api/v1/members/${userId}/voice?limit=50`);
  if (!data) return <Skeleton className="h-40 w-full" />;
  if (data.items.length === 0) return <EmptyState icon={Mic} title="Aucune session vocale" description="Seules les sessions observées par le bot sont listées ; aucun audio n’est jamais enregistré." />;
  return (
    <ul className="space-y-2 text-sm">
      {data.items.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3">
          <span className="font-medium">#{channelNames[s.channelId] ?? s.channelId}</span>
          <span className="text-muted">{formatDate(s.startedAt)}</span>
          <span>{s.durationSec !== null ? formatDuration(s.durationSec) : 'en cours'}</span>
          {s.origin === 'inferred' && <Badge tone="warning">Durée déduite</Badge>}
        </li>
      ))}
    </ul>
  );
}
