'use client';

import { BarChart3 } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '@/components/EmptyState';
import { Panel } from '@/components/Panel';
import { SANCTION_LABELS } from '@/lib/format';
import type { Overview } from '@/lib/types';

const AXIS = { stroke: '#5d5d66', fontSize: 11, tickLine: false, axisLine: false } as const;
const TOOLTIP = {
  contentStyle: { background: '#18181b', border: '1px solid #26262b', borderRadius: 8, fontSize: 12, boxShadow: '0 12px 30px -8px rgb(0 0 0 / 0.7)' },
  labelStyle: { color: '#8e8e98', marginBottom: 2 },
  cursor: { stroke: '#26262b' },
} as const;

const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' });

/** Évolution des membres (instantanés horaires réels) : aire accentuée, arrivées et départs en barres. */
export function MembersChart({ overview }: { overview: Overview }) {
  const data = overview.members.map((m) => ({ label: day(m.at), memberCount: m.memberCount, joins: m.joins, leaves: m.leaves }));
  return (
    <Panel title="Évolution des membres" action={<span className="text-xs text-faint">30 derniers jours</span>}>
      {data.length < 2 ? (
        <EmptyState icon={BarChart3} title="Pas encore de données" description="Un instantané est enregistré chaque heure ; la courbe apparaîtra après quelques heures." />
      ) : (
        <div role="img" aria-label="Courbe de l’effectif du serveur sur 30 jours" className="-ml-2">
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="members-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#d6243f" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="#d6243f" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1b1b1f" vertical={false} />
              <XAxis dataKey="label" {...AXIS} minTickGap={32} />
              <YAxis {...AXIS} width={44} domain={['dataMin - 5', 'dataMax + 5']} />
              <Tooltip {...TOOLTIP} />
              <Area type="monotone" dataKey="memberCount" name="Membres" stroke="#d6243f" strokeWidth={2} fill="url(#members-fill)" dot={false} activeDot={{ r: 4, fill: '#d6243f', stroke: '#111113', strokeWidth: 2 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

/** Sanctions par jour et répartition par type (réservé aux permissions de sanctions). */
export function SanctionsChart({ overview }: { overview: Overview }) {
  const data = (overview.sanctionsByDay ?? []).map((d) => ({ day: d.day.slice(5), total: Object.values(d.counts).reduce((a, b) => a + b, 0) }));
  const types = Object.entries(overview.sanctionsByType ?? {}).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...types.map(([, n]) => n));
  return (
    <Panel title="Sanctions" action={<span className="text-xs text-faint">30 derniers jours</span>}>
      {overview.sanctionsByDay === null ? (
        <p className="py-8 text-center text-[13px] text-muted">Indisponible avec vos permissions.</p>
      ) : data.length === 0 ? (
        <EmptyState icon={BarChart3} title="Aucune sanction" description="Aucune sanction n’a été prononcée sur la période." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_16rem]">
          <div role="img" aria-label="Sanctions prononcées par jour" className="-ml-2">
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="#1b1b1f" vertical={false} />
                <XAxis dataKey="day" {...AXIS} minTickGap={24} />
                <YAxis {...AXIS} width={30} allowDecimals={false} />
                <Tooltip {...TOOLTIP} cursor={{ fill: '#ffffff08' }} />
                <Bar dataKey="total" name="Sanctions" fill="#d6243f" radius={[3, 3, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ul className="space-y-2.5 self-center" aria-label="Répartition par type">
            {types.map(([type, n]) => (
              <li key={type} className="text-[12.5px]">
                <div className="mb-1 flex justify-between"><span className="text-muted">{SANCTION_LABELS[type] ?? type}</span><span className="tabular">{n}</span></div>
                <div className="h-1 overflow-hidden rounded-full bg-elevated"><div className="h-full rounded-full bg-accent/80" style={{ width: `${(n / max) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

export function StatsCharts({ overview }: { overview: Overview }) {
  return (
    <div className="space-y-4">
      <MembersChart overview={overview} />
      <SanctionsChart overview={overview} />
    </div>
  );
}
