'use client';

import { Check, ChevronDown, Hash, Plus, Search, Tags, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { Field } from '@/components/Form';
import { ChannelSelect, FormSheet, TabIntro, runAction, useTextChannels } from '@/components/messages/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useApi, useRoleNames } from '@/lib/hooks';
import { cn } from '@/lib/utils';

interface RolePanel { id: string; channelId: string; title: string; mode: string; roles: { roleId: string; label: string }[] }

/** Aperçu fidèle de ce que verront les membres : des boutons, ou un menu déroulant. */
function PanelPreview({ title, mode, labels }: { title: string; mode: string; labels: string[] }) {
  return (
    <div className="rounded-lg border border-line bg-bg p-4">
      <div className="border-l-4 border-accent pl-3">
        <p className="text-sm font-semibold">{title || 'Choisissez vos rôles'}</p>
        <p className="mt-0.5 text-xs text-muted">Cliquez pour obtenir ou retirer un rôle.</p>
      </div>
      {labels.length === 0 ? (
        <p className="mt-3 text-xs text-faint">Sélectionnez des rôles pour voir l’aperçu.</p>
      ) : mode === 'menu' ? (
        <div className="mt-3 flex h-9 items-center justify-between rounded-md border border-line bg-surface px-3 text-[13px] text-muted">Choisissez vos rôles…<ChevronDown className="h-4 w-4" aria-hidden /></div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">{labels.map((l) => <span key={l} className="rounded-md bg-hover px-3 py-1.5 text-[13px]">{l}</span>)}</div>
      )}
    </div>
  );
}

export function RolePanelsTab() {
  const { data, mutate } = useApi<{ items: RolePanel[] }>('/api/v1/role-panels');
  const { channels, name } = useTextChannels();
  const roleNames = useRoleNames();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState<string | null>(null);
  const [form, setForm] = useState({ channelId: '', mode: 'buttons', title: '', roleIds: [] as string[] });
  const [search, setSearch] = useState('');
  const items = data?.items;

  const roles = useMemo(() => Object.entries(roleNames).filter(([, n]) => n.toLowerCase().includes(search.trim().toLowerCase())), [roleNames, search]);
  const toggle = (id: string) => setForm((f) => ({ ...f, roleIds: f.roleIds.includes(id) ? f.roleIds.filter((r) => r !== id) : [...f.roleIds, id] }));
  const labels = form.roleIds.map((id) => roleNames[id] ?? id);

  async function publish() {
    setBusy(true);
    const ok = await runAction(
      apiFetch('/api/v1/role-panels', { method: 'POST', body: { channelId: form.channelId, mode: form.mode, title: form.title || undefined, roles: form.roleIds.map((roleId) => ({ roleId, label: roleNames[roleId] ?? roleId })) } }),
      'Panneau publié.',
      [mutate],
    );
    setBusy(false);
    if (ok) {
      setOpen(false);
      setForm({ channelId: '', mode: 'buttons', title: '', roleIds: [] });
    }
  }

  const create = <Button variant="primary" onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden />Nouveau panneau</Button>;

  return (
    <div className="space-y-4">
      <TabIntro title="Panneaux de rôles" description="Un message avec boutons ou menu : les membres s’attribuent eux-mêmes leurs rôles." action={create} />
      {!items ? (
        <div className="grid gap-3 md:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon={Tags} title="Aucun panneau de rôles" description="Créez un panneau pour que les membres choisissent leurs rôles d’un clic." action={create} />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {items.map((p) => (
            <li key={p.id} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{p.title}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-muted"><Hash className="h-3.5 w-3.5" aria-hidden />{name(p.channelId)}</p>
                </div>
                <div className="flex items-center gap-1">
                  <Badge tone="neutral">{p.mode === 'menu' ? 'Menu' : 'Boutons'}</Badge>
                  <Button size="sm" variant="ghost" aria-label={`Supprimer le panneau ${p.title}`} className="text-danger hover:text-danger" onClick={() => setToDelete(p.id)}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">{p.roles.map((r) => <span key={r.roleId} className="rounded-md bg-elevated px-2 py-0.5 text-xs ring-1 ring-inset ring-line">{r.label}</span>)}</div>
            </li>
          ))}
        </ul>
      )}

      <FormSheet open={open} onOpenChange={setOpen} title="Nouveau panneau de rôles" description="Le panneau est publié dans le salon choisi ; les membres cliquent pour ajouter ou retirer un rôle." submitLabel="Publier le panneau" busy={busy} canSubmit={form.channelId !== '' && form.roleIds.length > 0} onSubmit={() => void publish()}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Salon"><ChannelSelect required value={form.channelId} onChange={(v) => setForm({ ...form, channelId: v })} channels={channels} /></Field>
          <Field label="Titre" hint="Facultatif."><Input value={form.title} maxLength={100} placeholder="Choisissez vos rôles" onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
        </div>
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium">Présentation</p>
          <Segmented label="Présentation" value={form.mode} onChange={(v) => setForm({ ...form, mode: v })} options={[['buttons', 'Boutons'], ['menu', 'Menu déroulant']]} className="w-fit" />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium">Rôles proposés</p>
            <span className="text-xs text-muted tabular">{form.roleIds.length} sélectionné(s)</span>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-faint" aria-hidden />
            <Input className="pl-9" placeholder="Rechercher un rôle…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Rechercher un rôle" />
          </div>
          <div className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-line bg-bg p-2.5">
            {roles.length === 0 && <p className="text-xs text-faint">Aucun rôle.</p>}
            {roles.map(([id, n]) => {
              const on = form.roleIds.includes(id);
              return (
                <button key={id} type="button" aria-pressed={on} onClick={() => toggle(id)} className={cn('inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[13px] ring-1 ring-inset transition-colors', on ? 'bg-accent/15 text-fg ring-accent/50' : 'bg-elevated text-muted ring-line hover:text-fg')}>
                  {on && <Check className="h-3.5 w-3.5 text-accent" aria-hidden />}{n}
                </button>
              );
            })}
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium">Aperçu</p>
          <PanelPreview title={form.title} mode={form.mode} labels={labels} />
        </div>
      </FormSheet>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Supprimer ce panneau ?"
        description="Le panneau et son message Discord seront supprimés."
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          await apiFetch(`/api/v1/role-panels/${toDelete}`, { method: 'DELETE' });
          await mutate();
        }}
      />
    </div>
  );
}
