'use client';

import { BarChart3, Download } from 'lucide-react';
import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { StatCard } from '@/components/StatCard';
import { Segmented } from '@/components/ui/segmented';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { csvCell, downloadText } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Period { messages: number; activeMembers: number; joins: number; leaves: number; sanctions: number; voiceHours: number }
interface Analytics {
  current: Period; previous: Period;
  messagesByDay: { day: string; count: number }[];
  members: { day: string; memberCount: number }[];
  byHour: number[]; byWeekday: number[];
  topChannels: { channelId: string; count: number }[];
  peak: { hour: number; weekday: number } | null;
  note: string;
}

const WINDOWS = [7, 30, 90, 365];
const WEEKDAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
const WEEKDAYS_LONG = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const axis = { fontSize: 11, fill: '#5d5d66' };
const tip = { background: '#18181b', border: '1px solid #26262b', borderRadius: 8, fontSize: 12 };

const delta = (cur: number, prev: number) => ({ diff: cur - prev, pct: prev === 0 ? null : Math.round(((cur - prev) / prev) * 100) });

function Chart({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Panel title={title}>
      <div className="h-52">{children}</div>
    </Panel>
  );
}

export default function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const { data, error } = useApi<Analytics>(`/api/v1/analytics?days=${days}`);
  const { data: channels } = useApi<{ channels: { id: string; name: string }[] }>('/api/v1/discord/channels', { revalidateOnFocus: false });
  const channelName = (id: string) => channels?.channels.find((c) => c.id === id)?.name ?? id;

  const exportCsv = () => {
    if (!data) return;
    const lines = ['jour,messages', ...data.messagesByDay.map((d) => `${csvCell(d.day)},${d.count}`)];
    downloadText(`activite-${days}j.csv`, lines.join('\n'));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytique de la communauté"
        description="Activité, croissance et pics d’affluence, comparés à la période précédente de même durée."
        actions={
          <>
            <Segmented label="Période" value={String(days)} onChange={(v) => setDays(Number(v))} options={WINDOWS.map((w) => [String(w), `${w} j`] as const)} />
            <Button size="sm" onClick={exportCsv} disabled={!data}><Download className="h-3.5 w-3.5" aria-hidden />Exporter en CSV</Button>
          </>
        }
      />
      {error && <p role="alert" className="text-sm text-danger">{error.message}</p>}
      {!data && !error && <div className="space-y-4" aria-busy="true"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div><Skeleton className="h-56 rounded-xl" /></div>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard label="Messages" value={data.current.messages} delta={delta(data.current.messages, data.previous.messages)} />
            <StatCard label="Membres actifs" value={data.current.activeMembers} delta={delta(data.current.activeMembers, data.previous.activeMembers)} />
            <StatCard label="Arrivées" value={data.current.joins} delta={delta(data.current.joins, data.previous.joins)} hint={`${data.current.leaves} départs`} />
            <StatCard label="Vocal (heures)" value={data.current.voiceHours} delta={delta(data.current.voiceHours, data.previous.voiceHours)} />
            <StatCard label="Sanctions" value={data.current.sanctions} delta={delta(data.current.sanctions, data.previous.sanctions)} />
          </div>
          {data.current.messages === 0 ? (
            <EmptyState icon={BarChart3} title="Aucune activité enregistrée" description="Les statistiques apparaissent une fois l’ingestion d’activité active et des messages envoyés." />
          ) : (
            <>
              {data.peak && <p className="text-sm text-muted">Pic d’activité : <span className="text-fg">{data.peak.hour} h UTC</span> et <span className="text-fg">le {WEEKDAYS_LONG[data.peak.weekday]}</span>.</p>}
              <div className="grid gap-4 lg:grid-cols-2">
                <Chart title="Messages par jour">
                  <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.messagesByDay}><CartesianGrid stroke="#1b1b1f" vertical={false} /><XAxis dataKey="day" tick={axis} /><YAxis allowDecimals={false} tick={axis} /><Tooltip contentStyle={tip} /><Area dataKey="count" name="Messages" stroke="#d6243f" fill="#d6243f33" /></AreaChart></ResponsiveContainer>
                </Chart>
                <Chart title="Nombre de membres">
                  {data.members.length === 0 ? <p className="py-16 text-center text-sm text-muted">Aucun instantané sur la période.</p> : (
                    <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.members}><CartesianGrid stroke="#1b1b1f" vertical={false} /><XAxis dataKey="day" tick={axis} /><YAxis domain={['dataMin - 5', 'dataMax + 5']} allowDecimals={false} tick={axis} /><Tooltip contentStyle={tip} /><Area dataKey="memberCount" name="Membres" stroke="#38bdf8" fill="#38bdf833" /></AreaChart></ResponsiveContainer>
                  )}
                </Chart>
                <Chart title="Activité par heure (UTC)">
                  <ResponsiveContainer width="100%" height="100%"><BarChart data={data.byHour.map((count, h) => ({ h: `${h}h`, count }))}><CartesianGrid stroke="#1b1b1f" vertical={false} /><XAxis dataKey="h" tick={axis} interval={2} /><YAxis allowDecimals={false} tick={axis} /><Tooltip contentStyle={tip} /><Bar dataKey="count" name="Messages" fill="#d6243f" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer>
                </Chart>
                <Chart title="Activité par jour de la semaine">
                  <ResponsiveContainer width="100%" height="100%"><BarChart data={data.byWeekday.map((count, d) => ({ d: WEEKDAYS[d], count }))}><CartesianGrid stroke="#1b1b1f" vertical={false} /><XAxis dataKey="d" tick={axis} /><YAxis allowDecimals={false} tick={axis} /><Tooltip contentStyle={tip} /><Bar dataKey="count" name="Messages" fill="#e0637a" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer>
                </Chart>
              </div>
              <section className="space-y-2" aria-label="Salons les plus actifs">
                <h2 className="font-display text-[15px] font-medium">Salons les plus actifs</h2>
                <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line">
                  {data.topChannels.map((c) => {
                    const top = data.topChannels[0]?.count || 1;
                    return (
                      <li key={c.channelId} className="relative flex items-center justify-between px-4 py-2.5 text-[13px]">
                        <span aria-hidden className="absolute inset-y-0 left-0 bg-accent/10" style={{ width: `${Math.round((c.count / top) * 100)}%` }} />
                        <span className="relative">#{channelName(c.channelId)}</span>
                        <span className="relative tabular-nums text-muted">{c.count}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </>
          )}
          <p className="text-xs text-muted">{data.note}</p>
        </>
      )}
    </div>
  );
}
