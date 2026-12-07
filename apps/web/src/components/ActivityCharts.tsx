'use client';

import { BarChart3 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '@/components/EmptyState';
import { StatCard } from '@/components/StatCard';
import { formatDuration } from '@/lib/format';
import type { Analytics } from '@/lib/types';

const AXIS = { stroke: '#8a8e98', fontSize: 11 } as const;
const TOOLTIP = { contentStyle: { background: '#17181c', border: '1px solid #24262c', borderRadius: 6 } } as const;
const WEEKDAYS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];

function Chart({ title, data, x, y, name, channelNames }: { title: string; data: Record<string, string | number>[]; x: string; y: string; name: string; channelNames?: Record<string, string> }) {
  const rows = channelNames ? data.map((d) => ({ ...d, [x]: channelNames[String(d[x])] ?? String(d[x]) })) : data;
  return (
    <section className="rounded-lg border border-line bg-surface p-4" aria-label={title}>
      <h3 className="mb-3 text-sm font-medium">{title}</h3>
      {data.length === 0 || data.every((d) => d[y] === 0) ? (
        <EmptyState icon={BarChart3} title="Aucune donnée" description="Rien n'a été observé sur cette période." />
      ) : (
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={rows}>
            <CartesianGrid stroke="#24262c" vertical={false} />
            <XAxis dataKey={x} {...AXIS} />
            <YAxis {...AXIS} width={36} allowDecimals={false} />
            <Tooltip {...TOOLTIP} />
            <Bar dataKey={y} name={name} fill="#c8102e" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </section>
  );
}

/** Graphiques interactifs (infobulles au survol) pour l'activité d'un membre. */
export function ActivityCharts({ data, channelNames }: { data: Analytics; channelNames: Record<string, string> }) {
  const cmp = data.comparison;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Messages" value={data.messages.total} {...(cmp ? { delta: cmp.messages } : {})} />
        <StatCard label="Temps en vocal" value={formatDuration(data.voice.totalSec)} hint={`${data.voice.sessions} session(s)`} {...(cmp ? { delta: cmp.voiceSec } : {})} />
        <StatCard label="Sanctions" value={data.sanctionEvolution.reduce((n, d) => n + d.count, 0)} {...(cmp ? { delta: cmp.sanctions } : {})} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Chart title="Messages par jour" data={data.messages.byDay.map((d) => ({ day: d.day.slice(5), count: d.count }))} x="day" y="count" name="Messages" />
        <Chart title="Heures les plus actives (UTC)" data={data.messages.byHour.map((count, h) => ({ h: `${h}h`, count }))} x="h" y="count" name="Messages" />
        <Chart title="Jours les plus actifs" data={data.messages.byWeekday.map((count, d) => ({ d: WEEKDAYS[d] ?? String(d), count }))} x="d" y="count" name="Messages" />
        <Chart title="Salons les plus utilisés" data={data.messages.topChannels.map((c) => ({ channel: c.channelId, count: c.count }))} x="channel" y="count" name="Messages" channelNames={channelNames} />
        <Chart title="Vocal par jour (minutes)" data={data.voice.byDay.map((d) => ({ day: d.day.slice(5), min: Math.round(d.totalSec / 60) }))} x="day" y="min" name="Minutes" />
        <Chart title="Sanctions par jour" data={data.sanctionEvolution.map((d) => ({ day: d.day.slice(5), count: d.count }))} x="day" y="count" name="Sanctions" />
      </div>
    </div>
  );
}
