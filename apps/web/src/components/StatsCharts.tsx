'use client';

import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '@/components/EmptyState';
import type { Overview } from '@/lib/types';
import { BarChart3 } from 'lucide-react';

const AXIS = { stroke: '#8a8e98', fontSize: 11 } as const;
const TOOLTIP = { contentStyle: { background: '#17181c', border: '1px solid #24262c', borderRadius: 6 } } as const;

export function StatsCharts({ overview }: { overview: Overview }) {
  const members = overview.members.map((m) => ({ ...m, label: new Date(m.at).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) }));
  const sanctions = (overview.sanctionsByDay ?? []).map((d) => ({ day: d.day.slice(5), total: Object.values(d.counts).reduce((a, b) => a + b, 0) }));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-lg border border-line bg-surface p-4" aria-label="Évolution des membres">
        <h2 className="mb-3 text-sm font-medium">Effectif</h2>
        {members.length < 2 ? (
          <EmptyState icon={BarChart3} title="Pas encore de données" description="Un instantané est enregistré chaque heure ; le graphique apparaîtra après quelques heures." />
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={members}>
              <CartesianGrid stroke="#24262c" vertical={false} />
              <XAxis dataKey="label" {...AXIS} />
              <YAxis {...AXIS} width={40} domain={['dataMin - 5', 'dataMax + 5']} />
              <Tooltip {...TOOLTIP} />
              <Line type="monotone" dataKey="memberCount" name="Membres" stroke="#c8102e" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </section>
      <section className="rounded-lg border border-line bg-surface p-4" aria-label="Sanctions par jour">
        <h2 className="mb-3 text-sm font-medium">Sanctions (30 jours)</h2>
        {overview.sanctionsByDay === null ? (
          <p className="text-sm text-muted">Indisponible avec vos permissions.</p>
        ) : sanctions.length === 0 ? (
          <EmptyState icon={BarChart3} title="Aucune sanction" description="Aucune sanction n’a été prononcée sur la période." />
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={sanctions}>
              <CartesianGrid stroke="#24262c" vertical={false} />
              <XAxis dataKey="day" {...AXIS} />
              <YAxis {...AXIS} width={30} allowDecimals={false} />
              <Tooltip {...TOOLTIP} />
              <Bar dataKey="total" name="Sanctions" fill="#c8102e" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </section>
    </div>
  );
}
