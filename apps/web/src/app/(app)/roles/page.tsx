'use client';

import { AlertTriangle, ArrowDown, ArrowUp, Copy, Pencil, Plus, Search, ShieldCheck, Trash2, UserCog } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { runAction } from '@/components/messages/shared';
import { RoleEditor } from '@/components/roles/RoleEditor';
import { toHex, type Role } from '@/components/roles/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'manual' | 'managed' | 'sensitive';

export default function RolesPage() {
  const { data, mutate } = useApi<{ roles: Role[] }>('/api/v1/roles');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<{ role: Role | null } | null>(null);
  const [toDelete, setToDelete] = useState<Role[] | null>(null);

  const all = data?.roles;
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (all ?? []).filter((r) => (!q || r.name.toLowerCase().includes(q)) && (filter === 'all' || (filter === 'manual' && !r.managed) || (filter === 'managed' && r.managed) || (filter === 'sensitive' && r.dangerous.length > 0)));
  }, [all, search, filter]);
  const deletable = rows.filter((r) => !r.managed);

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const move = (r: Role, dir: -1 | 1) => {
    const sorted = all ?? [];
    const i = sorted.findIndex((x) => x.id === r.id);
    const neighbour = sorted[i + (dir === -1 ? -1 : 1)];
    if (!neighbour) return;
    void runAction(apiFetch(`/api/v1/roles/${r.id}/position`, { method: 'PUT', body: { position: neighbour.position } }), 'Rôle déplacé.', [mutate]);
  };

  async function deleteMany(list: Role[]) {
    let ok = 0;
    const errors: string[] = [];
    for (const r of list) {
      try {
        await apiFetch(`/api/v1/roles/${r.id}`, { method: 'DELETE' });
        ok++;
      } catch (e) {
        errors.push(`${r.name} : ${e instanceof Error ? e.message : 'échec'}`);
      }
    }
    setSelected(new Set());
    await mutate();
    if (ok > 0) toast.success(`${ok} rôle(s) supprimé(s).`);
    if (errors.length > 0) toast.error(errors.join('\n'), { duration: 9000 });
  }

  const add = <Button variant="primary" onClick={() => setEditor({ role: null })}><Plus className="h-4 w-4" aria-hidden />Nouveau rôle</Button>;

  return (
    <div className="space-y-5">
      <PageHeader title="Gestion des rôles" description="Créez, modifiez, copiez, réordonnez et supprimez les rôles du serveur. Les permissions sensibles sont signalées." actions={add} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-faint" aria-hidden />
          <Input className="pl-9" placeholder="Rechercher un rôle…" aria-label="Rechercher un rôle" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Segmented label="Filtrer" value={filter} onChange={(v) => setFilter(v as Filter)} options={[['all', 'Tous'], ['manual', 'Manuels'], ['managed', 'Intégrations'], ['sensitive', 'Sensibles']]} />
        <span className="ml-auto text-xs text-muted tabular">{all ? `${rows.length} / ${all.length} rôle${all.length > 1 ? 's' : ''}` : ''}</span>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2.5 text-[13px]" role="status">
          <span className="font-medium">{selected.size} sélectionné(s)</span>
          <Button size="sm" variant="danger" onClick={() => setToDelete((all ?? []).filter((r) => selected.has(r.id)))}><Trash2 className="h-4 w-4" aria-hidden />Supprimer la sélection</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Désélectionner</Button>
        </div>
      )}

      {!all ? (
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={UserCog} title="Aucun rôle" description={search || filter !== 'all' ? 'Aucun rôle ne correspond à ces filtres.' : 'Créez le premier rôle du serveur.'} {...(!search && filter === 'all' ? { action: add } : {})} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <div className="flex items-center gap-3 border-b border-line-soft px-4 py-2 text-xs text-muted">
            <input type="checkbox" aria-label="Tout sélectionner" checked={deletable.length > 0 && deletable.every((r) => selected.has(r.id))} onChange={(e) => setSelected(e.target.checked ? new Set(deletable.map((r) => r.id)) : new Set())} />
            <span className="flex-1">Rôle</span><span className="hidden w-20 text-right sm:block">Membres</span><span className="hidden w-24 text-right md:block">Permissions</span><span className="w-44 text-right">Actions</span>
          </div>
          <ul className="divide-y divide-line-soft">
            {rows.map((r) => {
              const idx = (all ?? []).findIndex((x) => x.id === r.id);
              return (
                <li key={r.id} className={cn('flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-hover/50', selected.has(r.id) && 'bg-accent/5')}>
                  <input type="checkbox" aria-label={`Sélectionner ${r.name}`} disabled={r.managed} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                  <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-line" style={{ background: r.color ? toHex(r.color) : 'transparent' }} aria-hidden />
                  <button type="button" onClick={() => setEditor({ role: r })} className="min-w-0 flex-1 truncate text-left text-[13px] font-medium hover:underline">{r.name}</button>
                  <span className="hidden items-center gap-1.5 sm:flex">
                    {r.managed && <Badge>Intégration</Badge>}
                    {r.dangerous.length > 0 && <Badge tone="warning" title={r.dangerous.join(', ')}><AlertTriangle className="h-3 w-3" aria-hidden />Sensible</Badge>}
                    {r.hoist && <Badge tone="info">Séparé</Badge>}
                  </span>
                  <span className="hidden w-20 text-right text-xs text-muted tabular sm:block">{r.memberCount}</span>
                  <span className="hidden w-24 text-right text-xs text-muted tabular md:flex md:items-center md:justify-end md:gap-1"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />{r.permissions.length}</span>
                  <span className="flex w-44 items-center justify-end gap-0.5">
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Monter ${r.name}`} disabled={r.managed || idx <= 0} onClick={() => move(r, -1)}><ArrowUp className="h-4 w-4" aria-hidden /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Descendre ${r.name}`} disabled={r.managed || idx >= (all?.length ?? 0) - 1} onClick={() => move(r, 1)}><ArrowDown className="h-4 w-4" aria-hidden /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Modifier ${r.name}`} onClick={() => setEditor({ role: r })}><Pencil className="h-4 w-4" aria-hidden /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Dupliquer ${r.name}`} onClick={() => void runAction(apiFetch(`/api/v1/roles/${r.id}/duplicate`, { method: 'POST', body: {} }), 'Rôle dupliqué.', [mutate])}><Copy className="h-4 w-4" aria-hidden /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-danger hover:text-danger" aria-label={`Supprimer ${r.name}`} disabled={r.managed} onClick={() => setToDelete([r])}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <RoleEditor role={editor?.role ?? null} open={editor !== null} onOpenChange={(o) => !o && setEditor(null)} onSaved={() => mutate()} />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={toDelete && toDelete.length > 1 ? `Supprimer ${toDelete.length} rôles ?` : `Supprimer le rôle « ${toDelete?.[0]?.name ?? ''} » ?`}
        description="Les membres perdent ce rôle et ses permissions. Action irréversible, tracée dans le journal d’audit. Un rôle encore utilisé par le bot est refusé."
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => { if (toDelete) await deleteMany(toDelete); }}
      />
    </div>
  );
}
