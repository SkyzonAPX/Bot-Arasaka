'use client';

import { Users } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { UserChip } from '@/components/UserChip';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { useApi } from '@/lib/hooks';
import { useIdentities } from '@/lib/identities';
import type { StaffRowDto } from '@/lib/types';

type Period = 'today' | 'week' | 'month' | 'custom';
const PERIODS: [Period, string][] = [['today', 'Aujourd’hui'], ['week', 'Cette semaine'], ['month', 'Ce mois'], ['custom', 'Personnalisée']];
const SERIES: [keyof StaffRowDto, string, string][] = [
  ['warns', 'Avertissements', '#c8102e'], ['timeouts', 'Exclusions', '#e0637a'], ['kicks', 'Expulsions', '#f59e0b'], ['bans', 'Bannissements', '#7f1d1d'],
  ['unbans', 'Débannissements', '#34d399'], ['roleChanges', 'Rôles', '#a78bfa'], ['notes', 'Notes', '#38bdf8'], ['adminActions', 'Administration', '#8a8e98'],
];

export default function StaffPage() {
  const [period, setPeriod] = useState<Period>('week');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const q = new URLSearchParams();
  if (period === 'custom') {
    if (from) q.set('from', new Date(`${from}T00:00:00`).toISOString());
    if (to) q.set('to', new Date(`${to}T23:59:59`).toISOString());
  } else q.set('period', period);
  const ready = period !== 'custom' || (from && to);
  const { data, error, isLoading } = useApi<{ rows: StaffRowDto[]; disclaimer: string }>(ready ? `/api/v1/staff/activity?${q}` : null);
  const cmpQuery = new URLSearchParams(q);
  cmpQuery.set('actorIds', picked.join(','));
  const { data: cmp } = useApi<{ rows: StaffRowDto[] }>(ready && picked.length >= 2 ? `/api/v1/staff/compare?${cmpQuery}` : null);
  const rows = data?.rows ?? [];
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const identities = useIdentities(rows.map((r) => r.actorId));
  const chartRows = (cmp?.rows ?? rows).map((r) => { const i = identities[r.actorId]; return { ...r, name: i ? (i.displayName ?? i.username) : r.actorId }; });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Activité du staff"
        description={data?.disclaimer ?? 'Compte des actions enregistrées sur la période, pas une mesure de qualité du travail.'}
        actions={<>
          <Segmented label="Période" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS} />
          {period === 'custom' && (<>
            <Input className="w-36" type="date" aria-label="Début" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input className="w-36" type="date" aria-label="Fin" value={to} onChange={(e) => setTo(e.target.value)} />
          </>)}
        </>}
      />
      {error ? <p role="alert" className="text-sm text-danger">{error.message}</p> : !ready ? <p className="text-sm text-muted">Choisissez les dates de début et de fin.</p> : isLoading ? <Skeleton className="h-64 w-full rounded-xl" /> : rows.length === 0 ? (
        <EmptyState icon={Users} title="Aucune action enregistrée" description="Aucun membre du staff n’a effectué d’action sur cette période." />
      ) : (<>
        <div className="overflow-hidden rounded-xl border border-line animate-fade-in">
          <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-surface text-left text-xs text-muted"><tr><th scope="col" className="px-4 py-2.5 font-medium">Comparer</th><th scope="col" className="px-4 py-2.5 font-medium">Modérateur</th>{SERIES.map(([k, l]) => <th key={k} scope="col" className="whitespace-nowrap px-3 py-2.5 font-medium">{l}</th>)}<th scope="col" className="px-3 py-2.5 font-medium">Total</th></tr></thead>
            <tbody className="divide-y divide-line-soft">
              {rows.map((r) => (
                <tr key={r.actorId} className="transition-colors hover:bg-surface">
                  <td className="px-4 py-2"><input type="checkbox" className="accent-[var(--color-accent)]" aria-label={`Comparer ${identities[r.actorId]?.displayName ?? identities[r.actorId]?.username ?? r.actorId}`} checked={picked.includes(r.actorId)} onChange={() => toggle(r.actorId)} /></td>
                  <td className="px-4 py-2"><UserChip id={r.actorId} identity={identities[r.actorId]} link /></td>
                  {SERIES.map(([k]) => <td key={k} className={`px-3 py-2 tabular-nums ${(r[k] as number) === 0 ? 'text-faint' : ''}`}>{r[k] as number}</td>)}
                  <td className="px-3 py-2 font-medium tabular-nums">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
        <Panel title={picked.length >= 2 ? 'Comparaison des modérateurs choisis' : 'Actions par modérateur'}>
          {picked.length === 1 && <p className="mb-2 text-xs text-muted">Cochez au moins deux modérateurs pour les comparer.</p>}
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chartRows}>
              <CartesianGrid stroke="#1b1b1f" vertical={false} />
              <XAxis dataKey="name" stroke="#5d5d66" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis stroke="#5d5d66" fontSize={11} allowDecimals={false} tickLine={false} axisLine={false} />
              <Tooltip cursor={{ fill: '#1f1f23' }} contentStyle={{ background: '#18181b', border: '1px solid #26262b', borderRadius: 8, fontSize: 12 }} />
              <Legend />
              {SERIES.map(([k, l, c]) => <Bar key={k} dataKey={k} name={l} stackId="a" fill={c} />)}
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </>)}
    </div>
  );
}
