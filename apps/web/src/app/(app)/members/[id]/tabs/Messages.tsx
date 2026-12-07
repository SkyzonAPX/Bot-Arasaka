'use client';

import { MessageSquare } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { StatCard } from '@/components/StatCard';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { ActivitySummary, Analytics } from '@/lib/types';

/** Messages enregistrés : métadonnées seulement (volumes, salons, horaires) — jamais le contenu. */
export function Messages({ userId, channelNames }: { userId: string; channelNames: Record<string, string> }) {
  const { data: s } = useApi<ActivitySummary>(`/api/v1/members/${userId}/activity`);
  const [from, to] = [new Date(Date.now() - 30 * 86_400_000).toISOString(), new Date().toISOString()];
  const { data: a } = useApi<Analytics>(`/api/v1/members/${userId}/analytics?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  if (!s || !a) return <Skeleton className="h-40 w-full" />;
  if (s.messageCount === 0 && a.messages.total === 0) {
    return <EmptyState icon={MessageSquare} title="Aucun message observé" description={s.observedSince ? `Observé depuis le ${formatDate(s.observedSince)}.` : 'Le bot n’enregistre que les messages envoyés après son installation, et uniquement leurs métadonnées.'} />;
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Messages observés (total)" value={s.messageCount} />
        <StatCard label="30 derniers jours" value={s.messagesLast30Days} />
        <StatCard label="7 derniers jours" value={s.messagesLast7Days} />
      </div>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Salons les plus utilisés (30 jours)</h3>
        <ul className="space-y-1 text-sm">{a.messages.topChannels.map((c) => <li key={c.channelId}>#{channelNames[c.channelId] ?? c.channelId} — {c.count}</li>)}</ul>
      </section>
      <p className="text-xs text-muted">Seuls les volumes et les horaires sont conservés : le contenu des messages n’est pas enregistré par cette fonction.</p>
    </div>
  );
}
