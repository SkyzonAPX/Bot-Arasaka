'use client';

import { Users } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '@/components/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { useApi } from '@/lib/hooks';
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
  const chartRows = (cmp?.rows ?? rows).map((r) => ({ ...r, name: r.actorId }));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Activité du staff</h1>
        <p className="text-sm text-muted">{data?.disclaimer ?? 'Compte des actions enregistrées sur la période, pas une mesure de qualité du travail.'}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="flex overflow-hidden rounded-md border border-line" role="group" aria-label="Période">
          {PERIODS.map(([k, label]) => <button key={k} aria-pressed={period === k} onClick={() => setPeriod(k)} className={`px-3 py-1.5 ${period === k ? 'bg-elevated text-fg' : 'text-muted'}`}>{label}</button>)}
        </div>
        {period === 'custom' && (<>
          <Input className="w-40" type="date" aria-label="Début" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input className="w-40" type="date" aria-label="Fin" value={to} onChange={(e) => setTo(e.target.value)} />
        </>)}
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error.message}</p> : !ready ? <p className="text-sm text-muted">Choisissez les dates de début et de fin.</p> : isLoading ? <Skeleton className="h-64 w-full" /> : rows.length === 0 ? (
        <EmptyState icon={Users} title="Aucune action enregistrée" description="Aucun membre du staff n’a effectué d’action sur cette période." />
      ) : (<>
        <div className="overflow-hidden rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-xs text-muted"><tr><th className="px-3 py-3">Comparer</th><th className="px-3 py-3">Modérateur</th>{SERIES.map(([k, l]) => <th key={k} className="px-3 py-3">{l}</th>)}<th className="px-3 py-3">Total</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.actorId}>
                  <td className="px-3 py-2"><input type="checkbox" aria-label={`Comparer ${r.actorId}`} checked={picked.includes(r.actorId)} onChange={() => toggle(r.actorId)} /></td>
                  <td className="px-3 py-2 font-mono text-xs">{r.actorId}</td>
                  {SERIES.map(([k]) => <td key={k} className="px-3 py-2">{r[k] as number}</td>)}
                  <td className="px-3 py-2 font-medium">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <section className="rounded-xl border border-line bg-surface p-4" aria-label="Graphique">
          <h2 className="mb-1 text-sm font-medium">{picked.length >= 2 ? 'Comparaison des modérateurs choisis' : 'Actions par modérateur'}</h2>
          {picked.length === 1 && <p className="mb-2 text-xs text-muted">Cochez au moins deux modérateurs pour les comparer.</p>}
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={chartRows}>
              <CartesianGrid stroke="#24262c" vertical={false} />
              <XAxis dataKey="name" stroke="#8a8e98" fontSize={11} />
              <YAxis stroke="#8a8e98" fontSize={11} allowDecimals={false} />
              <Tooltip contentStyle={{ background: '#17181c', border: '1px solid #24262c', borderRadius: 6 }} />
              <Legend />
              {SERIES.map(([k, l, c]) => <Bar key={k} dataKey={k} name={l} stackId="a" fill={c} />)}
            </BarChart>
          </ResponsiveContainer>
        </section>
      </>)}
    </div>
  );
}
