'use client';

import { CalendarDays, Check, Copy, Download, Filter, ListTree, ScrollText, Table2, X } from 'lucide-react';
import { useState } from 'react';
import { SavedViews } from '@/components/SavedViews';
import { toast } from 'sonner';
import useSWRInfinite from 'swr/infinite';
import { DiffView } from '@/components/DiffView';
import { EmptyState } from '@/components/EmptyState';
import { UserChip } from '@/components/UserChip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { actionIcon, actionLabel, OUTCOME_LABELS, SOURCE_LABELS } from '@/lib/auditLabels';
import { useAuth } from '@/lib/auth';
import { formatDate, formatDay } from '@/lib/format';
import { useIdentities } from '@/lib/identities';
import { useRealtime } from '@/lib/realtime';
import type { AuditRowDto, CursorPage } from '@/lib/types';
import { cn } from '@/lib/utils';

const OUTCOME_TONE = { success: 'success', denied: 'warning', failed: 'danger' } as const;
const OUTCOME_DOT = { success: 'bg-success', denied: 'bg-warning', failed: 'bg-danger' } as const;
const ORIGINS = ['dashboard', 'discord', 'automod', 'system', 'external'];

export interface AuditFilters { q: string; actorId: string; targetId: string; action: string; origin: string; outcome: string; from: string; to: string; correlationId: string }
const EMPTY: AuditFilters = { q: '', actorId: '', targetId: '', action: '', origin: '', outcome: '', from: '', to: '', correlationId: '' };

export function auditParams(f: Partial<AuditFilters>): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) {
    if (!v?.trim()) continue;
    p.set(k, k === 'from' ? new Date(`${v}T00:00:00`).toISOString() : k === 'to' ? new Date(`${v}T23:59:59`).toISOString() : v.trim());
  }
  return p;
}

const select = 'h-9 rounded-md border border-line bg-surface px-2.5 text-[13px] text-fg transition-colors hover:border-faint/60';

function Outcome({ value }: { value: string }) {
  return (
    <Badge tone={OUTCOME_TONE[value as keyof typeof OUTCOME_TONE] ?? 'neutral'}>
      <span className={cn('h-1.5 w-1.5 rounded-full', OUTCOME_DOT[value as keyof typeof OUTCOME_DOT] ?? 'bg-faint')} aria-hidden />
      {OUTCOME_LABELS[value] ?? value}
    </Badge>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={`Copier ${label}`}
      className="rounded p-1 text-faint transition-colors hover:bg-hover hover:text-fg"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setDone(true);
          toast.success('Copié dans le presse-papiers.');
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11.5px] text-faint">{label}</dt>
      <dd className="mt-0.5 break-all text-[13px]">{children}</dd>
    </div>
  );
}

/** Journal d'audit : filtres, tableau ou chronologie, pagination par curseur, panneau de détail avec diff et export. `fixed` impose des filtres (ex. fiche membre). */
export function AuditList({ fixed = {} }: { fixed?: Partial<AuditFilters> }) {
  const { can } = useAuth();
  const [f, setF] = useState<AuditFilters>(EMPTY);
  const [open, setOpen] = useState<AuditRowDto | null>(null);
  const [view, setView] = useState<'table' | 'timeline'>('table');
  const [advanced, setAdvanced] = useState(false);
  const params = auditParams({ ...f, ...fixed });
  const { data, size, setSize, isLoading, isValidating, error, mutate } = useSWRInfinite<CursorPage<AuditRowDto>, Error>(
    (_i, prev: CursorPage<AuditRowDto> | null) => {
      if (prev && !prev.nextCursor) return null;
      const p = new URLSearchParams(params);
      p.set('limit', '50');
      if (prev?.nextCursor) p.set('cursor', prev.nextCursor);
      return `/api/v1/audit?${p}`;
    },
    (url: string) => apiFetch<CursorPage<AuditRowDto>>(url),
    { keepPreviousData: true },
  );
  useRealtime(['audit.recorded'], () => void mutate());
  const rows = data?.flatMap((p) => p.items) ?? [];
  const more = data?.at(-1)?.nextCursor;
  const identities = useIdentities([...rows.flatMap((r) => [r.actorId, r.targetId]), open?.actorId, open?.targetId]);
  const set = (k: keyof AuditFilters, v: string) => setF({ ...f, [k]: v });
  const activeCount = (Object.keys(f) as (keyof AuditFilters)[]).filter((k) => f[k].trim() && !(k in fixed)).length;

  const exportAs = async (format: 'csv' | 'json') => {
    const p = new URLSearchParams(params);
    p.set('format', format);
    try {
      const res = await fetch(`/api/v1/audit/export?${p}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Export refusé.');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `audit.${format}`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success(`Export ${format.toUpperCase()} téléchargé.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export impossible.');
    }
  };

  const groups = new Map<string, AuditRowDto[]>();
  for (const r of rows) {
    const key = new Date(r.at).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input className="max-w-xs flex-1" type="search" aria-label="Rechercher" placeholder="Rechercher (action, motif…)" value={f.q} onChange={(e) => set('q', e.target.value)} />
          <div role="group" aria-label="Résultat" className="flex rounded-md border border-line p-0.5">
            {[['', 'Tous'], ['success', 'Réussis'], ['denied', 'Refusés'], ['failed', 'Échecs']].map(([v, label]) => (
              <button key={v} type="button" aria-pressed={f.outcome === v} onClick={() => set('outcome', v!)} className={cn('rounded px-2.5 py-1 text-xs transition-colors', f.outcome === v ? 'bg-hover text-fg' : 'text-muted hover:text-fg')}>{label}</button>
            ))}
          </div>
          <select aria-label="Origine" className={select} value={f.origin} onChange={(e) => set('origin', e.target.value)}>
            <option value="">Toutes origines</option>
            {ORIGINS.map((o) => <option key={o} value={o}>{SOURCE_LABELS[o] ?? o}</option>)}
          </select>
          <Button variant={advanced ? 'secondary' : 'ghost'} aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
            <Filter className="h-4 w-4" aria-hidden />Filtres{activeCount > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] text-white">{activeCount}</span>}
          </Button>
          <div className="ml-auto flex items-center gap-2">
            <div role="group" aria-label="Présentation" className="flex rounded-md border border-line p-0.5">
              <button type="button" aria-pressed={view === 'table'} aria-label="Tableau" onClick={() => setView('table')} className={cn('rounded p-1.5', view === 'table' ? 'bg-hover text-fg' : 'text-muted hover:text-fg')}><Table2 className="h-4 w-4" /></button>
              <button type="button" aria-pressed={view === 'timeline'} aria-label="Chronologie" onClick={() => setView('timeline')} className={cn('rounded p-1.5', view === 'timeline' ? 'bg-hover text-fg' : 'text-muted hover:text-fg')}><ListTree className="h-4 w-4" /></button>
            </div>
            {Object.keys(fixed).length === 0 && <SavedViews scope="audit" current={f} onApply={setF} />}
            {can('audit.export') && (
              <>
                <Button onClick={() => void exportAs('csv')}><Download className="h-4 w-4" aria-hidden />CSV</Button>
                <Button onClick={() => void exportAs('json')}><Download className="h-4 w-4" aria-hidden />JSON</Button>
              </>
            )}
          </div>
        </div>
        {advanced && (
          <div className="flex animate-fade-in flex-wrap items-center gap-2 border-t border-line-soft pt-3">
            {fixed.actorId === undefined && <Input className="w-44" aria-label="Auteur" placeholder="ID de l’auteur" value={f.actorId} onChange={(e) => set('actorId', e.target.value)} />}
            {fixed.targetId === undefined && <Input className="w-44" aria-label="Cible" placeholder="ID de la cible" value={f.targetId} onChange={(e) => set('targetId', e.target.value)} />}
            <Input className="w-52" aria-label="Action" placeholder="Action (ex. moderation.warn)" value={f.action} onChange={(e) => set('action', e.target.value)} />
            <label className="flex items-center gap-1.5 text-xs text-muted"><CalendarDays className="h-4 w-4" aria-hidden /><Input className="w-40" type="date" aria-label="Début" value={f.from} onChange={(e) => set('from', e.target.value)} />→<Input className="w-40" type="date" aria-label="Fin" value={f.to} onChange={(e) => set('to', e.target.value)} /></label>
          </div>
        )}
        {(activeCount > 0 || f.correlationId) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {f.correlationId && <Badge tone="info">Opération {f.correlationId.slice(0, 8)}…<button type="button" aria-label="Retirer le filtre d’opération" onClick={() => set('correlationId', '')}><X className="h-3 w-3" /></button></Badge>}
            <Button size="sm" variant="ghost" onClick={() => setF(EMPTY)}>Réinitialiser les filtres</Button>
          </div>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-danger">{error.message}</p>
      ) : isLoading ? (
        <div className="space-y-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={ScrollText} title="Aucune entrée" description="Aucune action enregistrée ne correspond à ces filtres." />
      ) : view === 'table' ? (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[820px] text-[13px]">
            <thead className="bg-surface text-left text-xs text-muted">
              <tr>{['Date', 'Action', 'Auteur', 'Cible', 'Origine', 'Résultat'].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {rows.map((r) => {
                const Icon = actionIcon(r.action);
                return (
                  <tr key={r.id} tabIndex={0} aria-label={`${actionLabel(r.action)} — détails`} className="cursor-pointer transition-colors hover:bg-surface focus-visible:bg-surface" onClick={() => setOpen(r)} onKeyDown={(e) => e.key === 'Enter' && setOpen(r)}>
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted tabular">{formatDate(r.at)}</td>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2.5"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-elevated text-muted"><Icon className="h-3.5 w-3.5" aria-hidden /></span>
                        <span className="leading-tight"><span className="block">{actionLabel(r.action)}</span><span className="block font-mono text-[10.5px] text-faint">{r.action}</span></span></span>
                    </td>
                    <td className="px-4 py-2.5"><UserChip id={r.actorId} identity={identities[r.actorId]} /></td>
                    <td className="px-4 py-2.5"><UserChip id={r.targetId} identity={r.targetId ? identities[r.targetId] : undefined} /></td>
                    <td className="px-4 py-2.5"><Badge>{SOURCE_LABELS[r.source] ?? r.source}</Badge></td>
                    <td className="px-4 py-2.5"><Outcome value={r.outcome} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-6">
          {[...groups].map(([day, list]) => (
            <section key={day} aria-label={formatDay(list[0]!.at)}>
              <h3 className="mb-3 text-xs font-medium text-faint first-letter:uppercase">{formatDay(list[0]!.at)}</h3>
              <ol className="relative ml-3 space-y-1 border-l border-line">
                {list.map((r) => {
                  const Icon = actionIcon(r.action);
                  return (
                    <li key={r.id} className="relative pl-6">
                      <span className={cn('absolute -left-[5px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-bg', OUTCOME_DOT[r.outcome as keyof typeof OUTCOME_DOT] ?? 'bg-faint')} aria-hidden />
                      <button type="button" onClick={() => setOpen(r)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-surface">
                        <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px]"><span className="font-medium">{actionLabel(r.action)}</span> <span className="text-muted">par {identities[r.actorId] ? (identities[r.actorId]!.displayName ?? identities[r.actorId]!.username) : r.actorId}{r.targetId ? ` → ${identities[r.targetId] ? (identities[r.targetId]!.displayName ?? identities[r.targetId]!.username) : r.targetId}` : ''}</span></span>
                          {r.reason && <span className="block truncate text-xs text-faint">{r.reason}</span>}
                        </span>
                        <Outcome value={r.outcome} />
                        <span className="w-12 shrink-0 text-right text-xs text-faint tabular">{new Date(r.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
      {more && <Button variant="secondary" disabled={isValidating} onClick={() => void setSize(size + 1)}>{isValidating ? 'Chargement…' : 'Charger plus'}</Button>}

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        {open && (
          <SheetContent side="right" aria-label="Détail de l’entrée" className="max-w-xl">
            <div className="border-b border-line px-6 pb-4 pt-5">
              <div className="flex items-center gap-2"><Outcome value={open.outcome} /><Badge>{SOURCE_LABELS[open.source] ?? open.source}</Badge></div>
              <DialogTitle className="mt-2 pr-8 font-display text-lg font-semibold">{actionLabel(open.action)}</DialogTitle>
              <DialogDescription className="text-xs text-muted"><span className="font-mono">{open.action}</span> · {formatDate(open.at)}</DialogDescription>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div><p className="mb-1.5 text-[11.5px] text-faint">Auteur</p><UserChip id={open.actorId} identity={identities[open.actorId]} link /></div>
                <div><p className="mb-1.5 text-[11.5px] text-faint">Cible</p><UserChip id={open.targetId} identity={open.targetId ? identities[open.targetId] : undefined} link /></div>
              </div>
              {open.reason && <Field label="Motif">{open.reason}</Field>}
              {(open.oldValue != null || open.newValue != null) && (
                <div><p className="mb-1.5 text-[11.5px] text-faint">Modifications</p><DiffView oldValue={open.oldValue} newValue={open.newValue} /></div>
              )}
              {open.meta != null && (
                <div><p className="mb-1.5 text-[11.5px] text-faint">Détails techniques</p><pre className="max-h-56 overflow-auto rounded-lg border border-line bg-bg p-3 font-mono text-[11.5px] text-muted">{JSON.stringify(open.meta, null, 2)}</pre></div>
              )}
              <dl className="grid gap-4 border-t border-line-soft pt-4 sm:grid-cols-2">
                <Field label="Code">{open.code}</Field>
                {open.commandId && <Field label="Commande">{open.commandId}</Field>}
                {open.ip !== undefined && <Field label="Adresse IP">{open.ip ?? '—'}</Field>}
                {open.ip !== undefined && <Field label="Navigateur">{open.userAgent ?? '—'}</Field>}
                {open.correlationId && <Field label="Corrélation"><span className="flex items-center gap-1 font-mono text-xs">{open.correlationId}<CopyButton value={open.correlationId} label="la corrélation" /></span></Field>}
              </dl>
            </div>
            {open.correlationId && fixed.correlationId === undefined && (
              <div className="border-t border-line px-6 py-3"><Button onClick={() => { set('correlationId', open.correlationId!); setOpen(null); }}>Voir la même opération</Button></div>
            )}
          </SheetContent>
        )}
      </Dialog>
    </div>
  );
}
