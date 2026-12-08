'use client';

import { BarChart3, Clock, Hash, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { Field } from '@/components/Form';
import { ChannelSelect, FormSheet, TabIntro, runAction, useTextChannels } from '@/components/messages/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface PollRow { id: string; channelId?: string; question: string; status: 'open' | 'closed'; closesAt: string | null; result: { options: { label: string; votes: number }[]; total: number } }

const DURATIONS: readonly (readonly [string, string])[] = [['1', '1 h'], ['6', '6 h'], ['24', '24 h'], ['72', '3 jours'], ['0', 'Manuelle']];
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;

function Results({ poll }: { poll: PollRow }) {
  const { options, total } = poll.result;
  const top = Math.max(...options.map((o) => o.votes), 0);
  return (
    <ul className="space-y-2">
      {options.map((o) => {
        const pct = total > 0 ? Math.round((o.votes / total) * 100) : 0;
        const lead = total > 0 && o.votes === top;
        return (
          <li key={o.label} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate">{o.label}</span>
              <span className="shrink-0 text-xs text-muted tabular">{o.votes} · {pct} %</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-elevated" role="img" aria-label={`${o.label} : ${pct} %`}>
              <div className={lead ? 'h-full rounded-full bg-accent' : 'h-full rounded-full bg-faint/70'} style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function PollPreview({ question, options }: { question: string; options: string[] }) {
  return (
    <div className="rounded-lg border border-line bg-bg p-4">
      <div className="border-l-4 border-accent pl-3">
        <p className="text-sm font-semibold">{question.trim() || 'Votre question'}</p>
        <ol className="mt-2 space-y-1 text-[13px] text-muted">
          {(options.some((o) => o.trim()) ? options.filter((o) => o.trim()) : ['Option 1', 'Option 2']).map((o, i) => <li key={i}>{i + 1}. {o}</li>)}
        </ol>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {(options.filter((o) => o.trim()).length ? options.filter((o) => o.trim()) : ['Option 1', 'Option 2']).map((o, i) => <span key={i} className="rounded-md bg-hover px-3 py-1.5 text-[13px]">{o}</span>)}
      </div>
    </div>
  );
}

export function PollsTab() {
  const { data, mutate } = useApi<{ items: PollRow[] }>('/api/v1/polls');
  const { channels, name } = useTextChannels();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ channelId: '', question: '', options: ['', ''], hours: '24' });
  const items = data?.items;

  const filled = form.options.map((o) => o.trim()).filter(Boolean);
  const setOption = (i: number, v: string) => setForm((f) => ({ ...f, options: f.options.map((o, j) => (j === i ? v : o)) }));

  async function launch() {
    setBusy(true);
    const hours = Number(form.hours);
    const ok = await runAction(
      apiFetch('/api/v1/polls', { method: 'POST', body: { channelId: form.channelId, question: form.question.trim(), options: filled, ...(hours > 0 ? { durationMs: Math.round(hours * 3_600_000) } : {}) } }),
      'Sondage publié.',
      [mutate],
    );
    setBusy(false);
    if (ok) {
      setOpen(false);
      setForm({ channelId: form.channelId, question: '', options: ['', ''], hours: form.hours });
    }
  }

  const create = <Button variant="primary" onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden />Nouveau sondage</Button>;
  const sorted = items ? [...items].sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open')) : undefined;

  return (
    <div className="space-y-4">
      <TabIntro title="Sondages" description="Posez une question à la communauté : les votes se font par boutons et les résultats se mettent à jour en direct." action={create} />
      {!sorted ? (
        <div className="grid gap-3 md:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-40 rounded-xl" />)}</div>
      ) : sorted.length === 0 ? (
        <EmptyState icon={BarChart3} title="Aucun sondage" description="Lancez votre premier sondage pour connaître l’avis des membres." action={create} />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {sorted.map((p) => (
            <li key={p.id} className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone={p.status === 'open' ? 'success' : 'neutral'}>{p.status === 'open' ? 'Ouvert' : 'Clos'}</Badge>
                  {p.status === 'open' && <Button size="sm" variant="secondary" onClick={() => void runAction(apiFetch(`/api/v1/polls/${p.id}/close`, { method: 'POST', body: {} }), 'Sondage clos.', [mutate])}>Clore maintenant</Button>}
                </div>
                <p className="text-sm font-medium leading-snug">{p.question}</p>
                <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
                  {p.channelId && <span className="inline-flex items-center gap-1"><Hash className="h-3.5 w-3.5" aria-hidden />{name(p.channelId)}</span>}
                  <span className="tabular">{p.result.total} vote(s)</span>
                  {p.closesAt && <span className="inline-flex items-center gap-1 tabular"><Clock className="h-3.5 w-3.5" aria-hidden />{p.status === 'open' ? 'se termine' : 'terminé'} le {formatDate(p.closesAt)}</span>}
                </p>
              </div>
              <Results poll={p} />
            </li>
          ))}
        </ul>
      )}

      <FormSheet open={open} onOpenChange={setOpen} title="Nouveau sondage" description="Le sondage est publié dans le salon choisi, avec un bouton par option." submitLabel="Lancer le sondage" busy={busy} canSubmit={form.channelId !== '' && form.question.trim() !== '' && filled.length >= MIN_OPTIONS} onSubmit={() => void launch()}>
        <Field label="Salon"><ChannelSelect required value={form.channelId} onChange={(v) => setForm({ ...form, channelId: v })} channels={channels} /></Field>
        <Field label="Question"><Input required value={form.question} maxLength={200} placeholder="Quel jeu pour la soirée de vendredi ?" onChange={(e) => setForm({ ...form, question: e.target.value })} /></Field>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium">Options</p>
            <span className="text-xs text-muted tabular">{form.options.length} / {MAX_OPTIONS}</span>
          </div>
          {form.options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-5 text-right text-xs text-faint tabular">{i + 1}</span>
              <Input value={o} maxLength={80} placeholder={`Option ${i + 1}`} aria-label={`Option ${i + 1}`} onChange={(e) => setOption(i, e.target.value)} />
              <Button type="button" size="icon" variant="ghost" aria-label={`Retirer l’option ${i + 1}`} disabled={form.options.length <= MIN_OPTIONS} onClick={() => setForm((f) => ({ ...f, options: f.options.filter((_, j) => j !== i) }))}><X className="h-4 w-4" aria-hidden /></Button>
            </div>
          ))}
          <Button type="button" size="sm" variant="secondary" disabled={form.options.length >= MAX_OPTIONS} onClick={() => setForm((f) => ({ ...f, options: [...f.options, ''] }))}><Plus className="h-4 w-4" aria-hidden />Ajouter une option</Button>
        </div>
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium">Durée</p>
          <Segmented label="Durée du sondage" value={DURATIONS.some(([v]) => v === form.hours) ? form.hours : ''} onChange={(v) => setForm({ ...form, hours: v })} options={DURATIONS} className="w-fit flex-wrap" />
          <p className="text-xs text-muted">{Number(form.hours) > 0 ? 'Le sondage se clôt tout seul à l’échéance.' : 'Il reste ouvert jusqu’à ce que vous le closiez.'}</p>
        </div>
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium">Aperçu</p>
          <PollPreview question={form.question} options={form.options} />
        </div>
      </FormSheet>
    </div>
  );
}
