'use client';

import { ArrowDown, ArrowUp, ChevronDown, FolderPlus, Hash, Lock, LockOpen, Megaphone, MessagesSquare, Pencil, Plus, Search, Trash2, Volume2, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ChannelEditor } from '@/components/channels/ChannelEditor';
import { SLOWMODES, kindOf, type Channel, type RoleLite } from '@/components/channels/types';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { Field } from '@/components/Form';
import { FormSheet, runAction } from '@/components/messages/shared';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const ICONS: Record<string, LucideIcon> = { text: Hash, voice: Volume2, forum: MessagesSquare, announcement: Megaphone, category: ChevronDown, other: Hash };
const byPosition = (a: Channel, b: Channel) => (a.position ?? 0) - (b.position ?? 0);
const CREATE_KINDS: readonly (readonly [string, string])[] = [['text', 'Texte'], ['voice', 'Vocal'], ['announcement', 'Annonces'], ['forum', 'Forum'], ['category', 'Catégorie']];

export default function ChannelsPage() {
  const { data, mutate } = useApi<{ channels: Channel[]; everyoneRoleId: string }>('/api/v1/channels');
  const { data: roleData } = useApi<{ roles: RoleLite[] }>('/api/v1/discord/roles');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Channel | null>(null);
  const [toDelete, setToDelete] = useState<Channel | null>(null);
  const [create, setCreate] = useState<{ open: boolean; type: string; name: string; parentId: string; topic: string; nsfw: boolean }>({ open: false, type: 'text', name: '', parentId: '', topic: '', nsfw: false });
  const [creating, setCreating] = useState(false);

  const channels = data?.channels;
  const categories = useMemo(() => (channels ?? []).filter((c) => c.type === 'category').sort(byPosition), [channels]);
  const q = search.trim().toLowerCase();
  const groups = useMemo(() => {
    const list = (channels ?? []).filter((c) => c.type !== 'category' && (!q || c.name.toLowerCase().includes(q) || (c.topic ?? '').toLowerCase().includes(q)));
    const sort = (x: Channel[]) => x.sort((a, b) => Number(a.type === 'voice') - Number(b.type === 'voice') || byPosition(a, b));
    return [
      { category: null as Channel | null, items: sort(list.filter((c) => !c.parentId || !categories.some((k) => k.id === c.parentId))) },
      ...categories.map((category) => ({ category, items: sort(list.filter((c) => c.parentId === category.id)) })),
    ].filter((g) => g.items.length > 0 || (g.category && !q));
  }, [channels, categories, q]);

  const patch = (c: Channel, body: object, ok: string) => runAction(apiFetch(`/api/v1/channels/${c.id}`, { method: 'PATCH', body }), ok, [mutate]);
  const act = (c: Channel, action: 'lock' | 'unlock') => runAction(apiFetch(`/api/v1/channels/${c.id}/${action}`, { method: 'POST', body: {} }), action === 'lock' ? 'Salon verrouillé.' : 'Salon déverrouillé.');
  function move(c: Channel, siblings: Channel[], dir: -1 | 1) {
    const i = siblings.findIndex((s) => s.id === c.id);
    const n = siblings[i + dir];
    if (n?.position !== undefined) void patch(c, { position: n.position }, 'Salon déplacé.');
  }

  async function submitCreate() {
    setCreating(true);
    const isCat = create.type === 'category';
    const ok = await runAction(
      apiFetch('/api/v1/channels', { method: 'POST', body: { name: create.name.trim(), type: create.type, ...(create.parentId && !isCat ? { parentId: create.parentId } : {}), ...(create.topic.trim() && !isCat && create.type !== 'voice' ? { topic: create.topic.trim() } : {}), ...(create.nsfw && !isCat && create.type !== 'voice' ? { nsfw: true } : {}) } }),
      isCat ? 'Catégorie créée.' : 'Salon créé.',
      [mutate],
    );
    setCreating(false);
    if (ok) setCreate((c) => ({ ...c, open: false, name: '', topic: '', nsfw: false }));
  }
  const openCreate = (type: string, parentId = '') => setCreate({ open: true, type, name: '', parentId, topic: '', nsfw: false });
  const toggleGroup = (id: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const roles = roleData?.roles ?? [];
  const actions = (
    <>
      <Button variant="secondary" onClick={() => openCreate('category')}><FolderPlus className="h-4 w-4" aria-hidden />Nouvelle catégorie</Button>
      <Button variant="primary" onClick={() => openCreate('text')}><Plus className="h-4 w-4" aria-hidden />Nouveau salon</Button>
    </>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Salons" description="Créez, renommez, déplacez et supprimez les salons et catégories, réglez le mode lent, le verrouillage et les permissions de chaque rôle." actions={actions} />
      <div className="relative w-full max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-faint" aria-hidden />
        <Input className="pl-9" placeholder="Rechercher un salon…" aria-label="Rechercher un salon" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {!channels ? (
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}</div>
      ) : groups.length === 0 ? (
        <EmptyState icon={Hash} title="Aucun salon" description={q ? 'Aucun salon ne correspond à cette recherche.' : 'Créez le premier salon du serveur.'} />
      ) : (
        <div className="space-y-4">
          {groups.map(({ category, items }) => {
            const id = category?.id ?? 'none';
            const open = !collapsed.has(id) || q !== '';
            return (
              <section key={id} className="overflow-hidden rounded-xl border border-line bg-surface" aria-label={category?.name ?? 'Sans catégorie'}>
                <header className="flex items-center gap-2 border-b border-line-soft bg-elevated/40 px-3 py-2">
                  <button type="button" onClick={() => toggleGroup(id)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted hover:text-fg">
                    <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 transition-transform', !open && '-rotate-90')} aria-hidden />
                    <span className="truncate">{category?.name ?? 'Sans catégorie'}</span>
                    <span className="font-normal normal-case tabular text-faint">{items.length}</span>
                  </button>
                  {category && (
                    <span className="flex items-center gap-0.5">
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Ajouter un salon dans ${category.name}`} onClick={() => openCreate('text', category.id)}><Plus className="h-4 w-4" aria-hidden /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Modifier la catégorie ${category.name}`} onClick={() => setEditing(category)}><Pencil className="h-3.5 w-3.5" aria-hidden /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-danger hover:text-danger" aria-label={`Supprimer la catégorie ${category.name}`} onClick={() => setToDelete(category)}><Trash2 className="h-3.5 w-3.5" aria-hidden /></Button>
                    </span>
                  )}
                </header>
                {open && (
                  <ul className="divide-y divide-line-soft">
                    {items.length === 0 && <li className="px-4 py-3 text-xs text-faint">Catégorie vide.</li>}
                    {items.map((c) => {
                      const Icon = ICONS[kindOf(c)] ?? Hash;
                      const text = c.type === 'text' || c.type === 'forum';
                      return (
                        <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 transition-colors hover:bg-hover/50">
                          <Icon className="h-4 w-4 shrink-0 text-faint" aria-hidden />
                          <button type="button" onClick={() => setEditing(c)} className="min-w-0 flex-1 text-left">
                            <span className="block truncate text-[13px] font-medium hover:underline">{c.name}</span>
                            {c.topic && <span className="block truncate text-xs text-muted">{c.topic}</span>}
                          </button>
                          <span className="flex items-center gap-1.5">
                            {c.nsfw && <Badge tone="danger">NSFW</Badge>}
                            {c.type === 'voice' && (c.userLimit ?? 0) > 0 && <Badge>{c.userLimit} max</Badge>}
                          </span>
                          {text && (
                            <Select className="w-24" value={String(c.slowmodeSeconds ?? 0)} aria-label={`Mode lent de ${c.name}`} onChange={(e) => void patch(c, { slowmodeSeconds: Number(e.target.value) }, 'Mode lent modifié.')}>
                              {SLOWMODES.map(([v, l]) => <option key={v} value={v}>{l === 'Off' ? 'Mode lent' : l}</option>)}
                            </Select>
                          )}
                          <span className="flex items-center gap-0.5">
                            {c.type === 'text' && <>
                              <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Verrouiller ${c.name}`} title="Verrouiller (plus d’écriture pour @everyone)" onClick={() => void act(c, 'lock')}><Lock className="h-4 w-4" aria-hidden /></Button>
                              <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Déverrouiller ${c.name}`} title="Déverrouiller" onClick={() => void act(c, 'unlock')}><LockOpen className="h-4 w-4" aria-hidden /></Button>
                            </>}
                            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Monter ${c.name}`} disabled={items.indexOf(c) === 0} onClick={() => move(c, items, -1)}><ArrowUp className="h-4 w-4" aria-hidden /></Button>
                            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Descendre ${c.name}`} disabled={items.indexOf(c) === items.length - 1} onClick={() => move(c, items, 1)}><ArrowDown className="h-4 w-4" aria-hidden /></Button>
                            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Modifier ${c.name}`} onClick={() => setEditing(c)}><Pencil className="h-4 w-4" aria-hidden /></Button>
                            <Button size="icon" variant="ghost" className="h-8 w-8 text-danger hover:text-danger" aria-label={`Supprimer ${c.name}`} onClick={() => setToDelete(c)}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      <ChannelEditor channel={editing} categories={categories} everyoneRoleId={data?.everyoneRoleId ?? ''} roles={roles} onClose={() => setEditing(null)} onSaved={() => mutate()} />

      <FormSheet open={create.open} onOpenChange={(o) => setCreate((c) => ({ ...c, open: o }))} title={create.type === 'category' ? 'Nouvelle catégorie' : 'Nouveau salon'} description="Le salon est créé tout de suite sur Discord ; vous pourrez régler ses permissions ensuite." submitLabel="Créer" busyLabel="Création…" busy={creating} canSubmit={create.name.trim() !== ''} onSubmit={() => void submitCreate()}>
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium">Type</p>
          <Segmented label="Type de salon" value={create.type} onChange={(v) => setCreate((c) => ({ ...c, type: v }))} options={CREATE_KINDS} className="w-fit flex-wrap" />
        </div>
        <Field label="Nom"><Input value={create.name} maxLength={100} placeholder={create.type === 'category' ? 'Communauté' : 'nouveau-salon'} onChange={(e) => setCreate((c) => ({ ...c, name: e.target.value }))} /></Field>
        {create.type !== 'category' && (
          <Field label="Catégorie">
            <Select className="w-full" value={create.parentId} onChange={(e) => setCreate((c) => ({ ...c, parentId: e.target.value }))}>
              <option value="">Aucune catégorie</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        )}
        {create.type !== 'category' && create.type !== 'voice' && (
          <>
            <Field label="Sujet" hint="Facultatif."><Textarea rows={2} maxLength={1024} value={create.topic} onChange={(e) => setCreate((c) => ({ ...c, topic: e.target.value }))} /></Field>
            <label className="flex items-center justify-between gap-4 text-[13px]"><span className="font-medium">Salon sensible (NSFW)</span><Switch label="Salon NSFW" checked={create.nsfw} onChange={(v) => setCreate((c) => ({ ...c, nsfw: v }))} /></label>
          </>
        )}
      </FormSheet>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Supprimer ${toDelete?.type === 'category' ? 'la catégorie' : 'le salon'} « ${toDelete?.name ?? ''} » ?`}
        description={toDelete?.type === 'category' ? 'La catégorie doit être vide. Action irréversible, tracée dans le journal d’audit.' : 'Le salon et tout son contenu seront supprimés sur Discord. Action irréversible, tracée dans le journal d’audit. Un salon utilisé par le bot est refusé.'}
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          await apiFetch(`/api/v1/channels/${toDelete.id}`, { method: 'DELETE' });
          await mutate();
        }}
      />
    </div>
  );
}
