'use client';

import { Activity } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
import { UserChip } from '@/components/UserChip';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import { useIdentities } from '@/lib/identities';
import { formatDate } from '@/lib/format';

interface Offender {
  userId: string; warns: number; timeouts: number; kicks: number; bans: number; hasActive: boolean;
  incidents: number; score: number; lastAt: string; suggestion: { action: string; label: string; reason: string };
}
interface Insights {
  windowDays: number; truncated: boolean;
  totals: { incidents: number; distinctMembers: number; repeatOffenders: number };
  trend: { current: number; previous: number; changePct: number | null };
  weekly: { week: string; count: number }[];
  offenders: Offender[];
  moderators: { moderatorId: string; count: number }[];
  disclaimer: string;
}

const WINDOWS = [30, 90, 180];

export default function ModerationInsightsPage() {
  const [days, setDays] = useState(90);
  const { data, error } = useApi<Insights>(`/api/v1/moderation/insights?days=${days}`);
  const identities = useIdentities([...(data?.offenders.map((o) => o.userId) ?? []), ...(data?.moderators.map((m) => m.moderatorId) ?? [])]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Intelligence de modération"
        description="Récidivistes, tendance des incidents et charge des modérateurs, calculés sur les sanctions enregistrées."
        actions={
          <div className="flex gap-1" role="group" aria-label="Période">
            {WINDOWS.map((w) => (
              <button key={w} onClick={() => setDays(w)} aria-pressed={days === w}
                className={`rounded-md border px-3 py-1 text-xs ${days === w ? 'border-accent text-fg' : 'border-line text-muted hover:text-fg'}`}>
                {w} j
              </button>
            ))}
          </div>
        }
      />
      {error && <p role="alert" className="text-sm text-danger">{error.message}</p>}
      {!data && !error && <Skeleton className="h-40 w-full" />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Incidents sur la période" value={data.totals.incidents}
              {...(data.trend.previous > 0 ? { delta: { diff: data.trend.current - data.trend.previous, pct: data.trend.changePct } } : { hint: 'Pas de période précédente à comparer.' })} />
            <StatCard label="Membres concernés" value={data.totals.distinctMembers} />
            <StatCard label="Récidivistes (≥ 2 incidents)" value={data.totals.repeatOffenders} />
          </div>
          {data.truncated && <p className="text-xs text-warning">Volume très élevé : seuls les incidents les plus récents sont pris en compte.</p>}
          <section className="rounded-xl border border-line bg-surface p-4" aria-label="Incidents par semaine">
            <h2 className="mb-3 text-sm font-medium">Incidents par semaine</h2>
            {data.weekly.length === 0 ? <EmptyState icon={Activity} title="Aucun incident sur la période" /> : (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.weekly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#2a2d36" />
                    <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#8a8e98' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#8a8e98' }} />
                    <Tooltip contentStyle={{ background: '#14161b', border: '1px solid #2a2d36' }} />
                    <Bar dataKey="count" name="Incidents" fill="#c8102e" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
          <section className="space-y-2" aria-label="Récidivistes">
            <h2 className="text-sm font-medium">Récidivistes et action suggérée</h2>
            {data.offenders.length === 0 ? <EmptyState icon={Activity} title="Aucun récidiviste" description="Aucun membre n’a cumulé deux incidents sur la période." /> : (
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full text-sm">
                  <thead className="bg-surface text-left text-xs text-muted">
                    <tr><th className="p-3">Membre</th><th className="p-3">Risque</th><th className="p-3">Historique</th><th className="p-3">Dernier incident</th><th className="p-3">Suggestion</th></tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.offenders.map((o) => (
                      <tr key={o.userId}>
                        <td className="p-3"><UserChip id={o.userId} identity={identities[o.userId]} link /></td>
                        <td className="p-3 tabular-nums">{o.score}/100{o.hasActive && <span className="ml-2 text-xs text-warning">sanction active</span>}</td>
                        <td className="p-3 text-xs text-muted">{o.warns} avert. · {o.timeouts} sourdines · {o.kicks} expuls. · {o.bans} bans</td>
                        <td className="p-3 text-xs text-muted">{formatDate(o.lastAt)}</td>
                        <td className="p-3">
                          <Link href={`/members/${o.userId}`} className="text-[13px] hover:underline">{o.suggestion.label}</Link>
                          <p className="text-xs text-muted">{o.suggestion.reason}</p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="space-y-2" aria-label="Répartition par modérateur">
            <h2 className="text-sm font-medium">Sanctions par modérateur</h2>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {data.moderators.map((m) => (
                <li key={m.moderatorId} className="flex items-center justify-between p-3"><UserChip id={m.moderatorId} identity={identities[m.moderatorId]} /><span className="tabular-nums text-sm">{m.count}</span></li>
              ))}
              {data.moderators.length === 0 && <li className="p-3 text-sm text-muted">Aucune donnée.</li>}
            </ul>
          </section>
          <p className="text-xs text-muted">{data.disclaimer}</p>
        </>
      )}
    </div>
  );
}
