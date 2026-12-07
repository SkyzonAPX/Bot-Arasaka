'use client';

import { BarChart3, Download } from 'lucide-react';
import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatCard } from '@/components/StatCard';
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
const axis = { fontSize: 11, fill: '#8a8e98' };
const tip = { background: '#14161b', border: '1px solid #2a2d36' };

const delta = (cur: number, prev: number) => ({ diff: cur - prev, pct: prev === 0 ? null : Math.round(((cur - prev) / prev) * 100) });

function Chart({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-4">
      <h2 className="mb-3 text-sm font-medium">{title}</h2>
      <div className="h-52">{children}</div>
    </section>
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
            <div className="flex gap-1" role="group" aria-label="Période">
              {WINDOWS.map((w) => (
                <button key={w} onClick={() => setDays(w)} aria-pressed={days === w} className={`rounded-md border px-3 py-1 text-xs ${days === w ? 'border-accent text-fg' : 'border-line text-muted hover:text-fg'}`}>{w} j</button>
              ))}
            </div>
            <Button onClick={exportCsv} disabled={!data}><Download className="h-4 w-4" aria-hidden />CSV</Button>
          </>
        }
      />
      {error && <p role="alert" className="text-sm text-danger">{error.message}</p>}
      {!data && !error && <Skeleton className="h-40 w-full" />}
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
                  <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.messagesByDay}><CartesianGrid strokeDasharray="3 3" stroke="#2a2d36" /><XAxis dataKey="day" tick={axis} /><YAxis allowDecimals={false} tick={axis} /><Tooltip contentStyle={tip} /><Area dataKey="count" name="Messages" stroke="#c8102e" fill="#c8102e33" /></AreaChart></ResponsiveContainer>
                </Chart>
                <Chart title="Nombre de membres">
                  {data.members.length === 0 ? <p className="py-16 text-center text-sm text-muted">Aucun instantané sur la période.</p> : (
                    <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.members}><CartesianGrid strokeDasharray="3 3" stroke="#2a2d36" /><XAxis dataKey="day" tick={axis} /><YAxis domain={['dataMin - 5', 'dataMax + 5']} allowDecimals={false} tick={axis} /><Tooltip contentStyle={tip} /><Area dataKey="memberCount" name="Membres" stroke="#38bdf8" fill="#38bdf833" /></AreaChart></ResponsiveContainer>
                  )}
                </Chart>
                <Chart title="Activité par heure (UTC)">
                  <ResponsiveContainer width="100%" height="100%"><BarChart data={data.byHour.map((count, h) => ({ h: `${h}h`, count }))}><CartesianGrid strokeDasharray="3 3" stroke="#2a2d36" /><XAxis dataKey="h" tick={axis} interval={2} /><YAxis allowDecimals={false} tick={axis} /><Tooltip contentStyle={tip} /><Bar dataKey="count" name="Messages" fill="#c8102e" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer>
                </Chart>
                <Chart title="Activité par jour de la semaine">
                  <ResponsiveContainer width="100%" height="100%"><BarChart data={data.byWeekday.map((count, d) => ({ d: WEEKDAYS[d], count }))}><CartesianGrid strokeDasharray="3 3" stroke="#2a2d36" /><XAxis dataKey="d" tick={axis} /><YAxis allowDecimals={false} tick={axis} /><Tooltip contentStyle={tip} /><Bar dataKey="count" name="Messages" fill="#e0637a" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer>
                </Chart>
              </div>
              <section className="space-y-2" aria-label="Salons les plus actifs">
                <h2 className="text-sm font-medium">Salons les plus actifs</h2>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {data.topChannels.map((c) => <li key={c.channelId} className="flex items-center justify-between p-3 text-sm"><span>#{channelName(c.channelId)}</span><span className="tabular-nums text-muted">{c.count}</span></li>)}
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
