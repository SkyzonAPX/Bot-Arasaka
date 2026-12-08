'use client';

import { Activity } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { Segmented } from '@/components/ui/segmented';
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
          <Segmented label="Période" value={String(days)} onChange={(v) => setDays(Number(v))} options={WINDOWS.map((w) => [String(w), `${w} j`] as const)} />
        }
      />
      {error && <p role="alert" className="text-sm text-danger">{error.message}</p>}
      {!data && !error && <div className="space-y-4" aria-busy="true"><div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div><Skeleton className="h-56 rounded-xl" /></div>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Incidents sur la période" value={data.totals.incidents}
              {...(data.trend.previous > 0 ? { delta: { diff: data.trend.current - data.trend.previous, pct: data.trend.changePct } } : { hint: 'Pas de période précédente à comparer.' })} />
            <StatCard label="Membres concernés" value={data.totals.distinctMembers} />
            <StatCard label="Récidivistes (≥ 2 incidents)" value={data.totals.repeatOffenders} />
          </div>
          {data.truncated && <p className="text-xs text-warning">Volume très élevé : seuls les incidents les plus récents sont pris en compte.</p>}
          <Panel title="Incidents par semaine">
            {data.weekly.length === 0 ? <EmptyState icon={Activity} title="Aucun incident sur la période" /> : (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.weekly}>
                    <CartesianGrid stroke="#1b1b1f" vertical={false} />
                    <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#5d5d66' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5d5d66' }} />
                    <Tooltip cursor={{ fill: '#1f1f23' }} contentStyle={{ background: '#18181b', border: '1px solid #26262b', borderRadius: 8, fontSize: 12 }} />
                    <Bar dataKey="count" name="Incidents" fill="#d6243f" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>
          <section className="space-y-2" aria-label="Récidivistes">
            <h2 className="font-display text-[15px] font-medium">Récidivistes et action suggérée</h2>
            {data.offenders.length === 0 ? <EmptyState icon={Activity} title="Aucun récidiviste" description="Aucun membre n’a cumulé deux incidents sur la période." /> : (
              <div className="overflow-x-auto rounded-xl border border-line animate-fade-in">
                <table className="w-full text-[13px]">
                  <thead className="bg-surface text-left text-xs text-muted">
                    <tr><th className="p-3">Membre</th><th className="p-3">Risque</th><th className="p-3">Historique</th><th className="p-3">Dernier incident</th><th className="p-3">Suggestion</th></tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {data.offenders.map((o) => (
                      <tr key={o.userId} className="transition-colors hover:bg-surface">
                        <td className="p-3"><UserChip id={o.userId} identity={identities[o.userId]} link /></td>
                        <td className="p-3">
                          <span className="flex items-center gap-2 tabular-nums">
                            <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-elevated"><span className={`block h-full rounded-full ${o.score >= 70 ? 'bg-danger' : o.score >= 40 ? 'bg-warning' : 'bg-faint'}`} style={{ width: `${Math.min(100, o.score)}%` }} /></span>
                            {o.score}/100
                          </span>
                          {o.hasActive && <span className="text-xs text-warning">sanction active</span>}
                        </td>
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
            <h2 className="font-display text-[15px] font-medium">Sanctions par modérateur</h2>
            <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line">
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
