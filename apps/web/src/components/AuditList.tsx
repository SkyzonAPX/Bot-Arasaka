'use client';

import { Download, ScrollText } from 'lucide-react';
import { useState } from 'react';
import useSWRInfinite from 'swr/infinite';
import { EmptyState } from '@/components/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import type { AuditRowDto, CursorPage } from '@/lib/types';

const OUTCOME_TONE = { success: 'success', denied: 'warning', failed: 'danger' } as const;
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

/** Journal d'audit : filtres, pagination par curseur, panneau de détail et export. `fixed` impose des filtres (ex. fiche membre). */
export function AuditList({ fixed = {} }: { fixed?: Partial<AuditFilters> }) {
  const { can } = useAuth();
  const [f, setF] = useState<AuditFilters>(EMPTY);
  const [open, setOpen] = useState<AuditRowDto | null>(null);
  const params = auditParams({ ...f, ...fixed });
  const { data, size, setSize, isLoading, isValidating, error } = useSWRInfinite<CursorPage<AuditRowDto>, Error>(
    (_i, prev: CursorPage<AuditRowDto> | null) => {
      if (prev && !prev.nextCursor) return null;
      const p = new URLSearchParams(params);
      p.set('limit', '50');
      if (prev?.nextCursor) p.set('cursor', prev.nextCursor);
      return `/api/v1/audit?${p}`;
    },
    (url: string) => apiFetch<CursorPage<AuditRowDto>>(url),
  );
  const rows = data?.flatMap((p) => p.items) ?? [];
  const more = data?.at(-1)?.nextCursor;
  const set = (k: keyof AuditFilters, v: string) => setF({ ...f, [k]: v });
  const sel = 'h-9 rounded-md border border-line bg-surface px-3 text-sm';

  const exportAs = async (format: 'csv' | 'json') => {
    const p = new URLSearchParams(params);
    p.set('format', format);
    const res = await fetch(`/api/v1/audit/export?${p}`, { credentials: 'include' });
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `audit.${format}`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Input className="max-w-xs" type="search" aria-label="Rechercher" placeholder="Rechercher (action, motif…)" value={f.q} onChange={(e) => set('q', e.target.value)} />
        {fixed.actorId === undefined && <Input className="w-44" aria-label="Auteur" placeholder="ID de l’auteur" value={f.actorId} onChange={(e) => set('actorId', e.target.value)} />}
        {fixed.targetId === undefined && <Input className="w-44" aria-label="Cible" placeholder="ID de la cible" value={f.targetId} onChange={(e) => set('targetId', e.target.value)} />}
        <Input className="w-44" aria-label="Action" placeholder="Action (ex. member.warn)" value={f.action} onChange={(e) => set('action', e.target.value)} />
        <select aria-label="Origine" className={sel} value={f.origin} onChange={(e) => set('origin', e.target.value)}>
          <option value="">Toutes origines</option>
          {ORIGINS.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <select aria-label="Résultat" className={sel} value={f.outcome} onChange={(e) => set('outcome', e.target.value)}>
          <option value="">Tous résultats</option>
          <option value="success">Réussi</option><option value="denied">Refusé</option><option value="failed">Échec</option>
        </select>
        <Input className="w-40" type="date" aria-label="Début" value={f.from} onChange={(e) => set('from', e.target.value)} />
        <Input className="w-40" type="date" aria-label="Fin" value={f.to} onChange={(e) => set('to', e.target.value)} />
        <Button variant="ghost" onClick={() => setF(EMPTY)}>Réinitialiser</Button>
        {can('audit.export') && (
          <>
            <Button onClick={() => void exportAs('csv')}><Download className="h-4 w-4" aria-hidden />CSV</Button>
            <Button onClick={() => void exportAs('json')}><Download className="h-4 w-4" aria-hidden />JSON</Button>
          </>
        )}
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error.message}</p> : isLoading ? <Skeleton className="h-48 w-full" /> : rows.length === 0 ? (
        <EmptyState icon={ScrollText} title="Aucune entrée" description="Aucune action enregistrée ne correspond à ces filtres." />
      ) : (
        <div className="overflow-hidden rounded-lg border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-3">Date</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Auteur</th><th className="px-4 py-3">Cible</th><th className="px-4 py-3">Origine</th><th className="px-4 py-3">Résultat</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} tabIndex={0} className="cursor-pointer hover:bg-surface" onClick={() => setOpen(r)} onKeyDown={(e) => e.key === 'Enter' && setOpen(r)}>
                  <td className="px-4 py-2 whitespace-nowrap">{formatDate(r.at)}</td>
                  <td className="px-4 py-2"><span className="font-mono text-xs">{r.action}</span></td>
                  <td className="px-4 py-2 font-mono text-xs text-muted">{r.actorId}</td>
                  <td className="px-4 py-2 font-mono text-xs text-muted">{r.targetId ?? '—'}</td>
                  <td className="px-4 py-2"><Badge>{r.source}</Badge></td>
                  <td className="px-4 py-2"><Badge tone={OUTCOME_TONE[r.outcome as keyof typeof OUTCOME_TONE] ?? 'neutral'}>{r.outcome}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more && <Button variant="secondary" disabled={isValidating} onClick={() => void setSize(size + 1)}>{isValidating ? 'Chargement…' : 'Charger plus'}</Button>}
      {open && (
        <aside role="dialog" aria-label="Détail de l’entrée" className="fixed inset-y-0 right-0 z-40 w-full max-w-md space-y-3 overflow-y-auto border-l border-line bg-surface p-5 shadow-xl">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Détail</h2><Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Fermer</Button></div>
          <dl className="space-y-2 text-sm">
            {([['Date', formatDate(open.at)], ['Action', open.action], ['Code', open.code], ['Auteur', open.actorId], ['Cible', open.targetId ?? '—'], ['Origine', open.source], ['Résultat', open.outcome], ['Motif', open.reason ?? '—'], ['Corrélation', open.correlationId ?? '—'], ['Commande', open.commandId ?? '—'], ...(open.ip !== undefined ? [['Adresse IP', open.ip ?? '—'], ['Navigateur', open.userAgent ?? '—']] : [])] as [string, string][]).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="break-all">{v}</dd></div>
            ))}
          </dl>
          {(['oldValue', 'newValue', 'meta'] as const).map((k) => open[k] != null && (
            <div key={k}><p className="text-xs text-muted">{k === 'oldValue' ? 'Ancienne valeur' : k === 'newValue' ? 'Nouvelle valeur' : 'Détails'}</p><pre className="overflow-x-auto rounded bg-elevated p-2 text-xs">{JSON.stringify(open[k], null, 2)}</pre></div>
          ))}
          {open.correlationId && fixed.correlationId === undefined && <Button size="sm" onClick={() => { set('correlationId', open.correlationId!); setOpen(null); }}>Voir la même opération</Button>}
        </aside>
      )}
    </div>
  );
}
