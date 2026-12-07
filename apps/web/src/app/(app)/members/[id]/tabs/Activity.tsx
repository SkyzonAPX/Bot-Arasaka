'use client';

import { Download } from 'lucide-react';
import { useState } from 'react';
import { ActivityCharts } from '@/components/ActivityCharts';
import { StatCard } from '@/components/StatCard';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { csvCell, downloadText, formatDate, formatDuration } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { ActivitySummary, Analytics } from '@/lib/types';

const DAY = 86_400_000;

/** Statistiques individuelles : période, comparaison avec la période précédente, export. */
export function Activity({ userId, can, channelNames }: { userId: string; can: (p: string) => boolean; channelNames: Record<string, string> }) {
  const [days, setDays] = useState(30);
  const [compare, setCompare] = useState(true);
  const [anchor] = useState(() => Date.now());
  const to = new Date(anchor);
  const from = new Date(anchor - days * DAY);
  const q = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  if (compare) {
    q.set('compareFrom', new Date(anchor - 2 * days * DAY).toISOString());
    q.set('compareTo', from.toISOString());
  }
  const { data: summary } = useApi<ActivitySummary>(`/api/v1/members/${userId}/activity`);
  const { data, error } = useApi<Analytics>(`/api/v1/members/${userId}/analytics?${q}`);

  const exportCsv = () => {
    if (!data) return;
    const rows = [['jour', 'messages'], ...data.messages.byDay.map((d) => [d.day, d.count])];
    downloadText(`activite-${userId}.csv`, `${rows.map((r) => r.map(csvCell).join(',')).join('\n')}\n`);
  };

  return (
    <div className="space-y-4">
      {summary && (
        <div className="grid gap-3 sm:grid-cols-4">
          <StatCard label="Messages (7 jours)" value={summary.messagesLast7Days} />
          <StatCard label="Messages (30 jours)" value={summary.messagesLast30Days} />
          <StatCard label="Vocal (total)" value={formatDuration(summary.voiceTotalSec)} hint={summary.inVoiceNow ? 'En vocal maintenant' : undefined} />
          <StatCard label="Dernière activité" value={formatDate(summary.lastActivityAt)} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="flex overflow-hidden rounded-md border border-line" role="group" aria-label="Période">
          {[7, 30, 90].map((d) => <button key={d} aria-pressed={days === d} className={`px-3 py-1.5 ${days === d ? 'bg-elevated text-fg' : 'text-muted'}`} onClick={() => setDays(d)}>{d} jours</button>)}
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />Comparer à la période précédente</label>
        {can('activity.export') && <Button size="sm" onClick={exportCsv} disabled={!data}><Download className="h-4 w-4" aria-hidden />Exporter (CSV)</Button>}
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error.message}</p> : !data ? <Skeleton className="h-64 w-full" /> : <ActivityCharts data={data} channelNames={channelNames} />}
      <p className="text-xs text-muted">{summary?.observedSince ? `Données observées depuis le ${formatDate(summary.observedSince)} : rien n’est reconstitué avant.` : 'Aucune activité observée pour ce membre : le bot n’enregistre que ce qu’il voit après son installation.'}</p>
    </div>
  );
}
