'use client';

import { ROLE_PERMISSION_GROUPS } from '@arasaka/shared';
import { AlertTriangle, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Field } from '@/components/Form';
import { FormSheet, runAction } from '@/components/messages/shared';
import { COLOR_PRESETS, fromHex, toHex, type Role } from '@/components/roles/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

const DANGEROUS = new Set(['Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'ManageWebhooks', 'BanMembers', 'KickMembers', 'ModerateMembers', 'MentionEveryone']);
interface Draft { name: string; color: number; hoist: boolean; mentionable: boolean; permissions: string[] }
const EMPTY: Draft = { name: '', color: 0, hoist: false, mentionable: false, permissions: [] };

/** Éditeur de rôle : identité, options d'affichage, et toutes les permissions Discord regroupées avec recherche. */
export function RoleEditor({ role, open, onOpenChange, onSaved }: { role: Role | null; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => Promise<unknown> }) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setDraft(role ? { name: role.name, color: role.color, hoist: role.hoist, mentionable: role.mentionable, permissions: role.permissions } : EMPTY);
      setSearch('');
    }
  }, [open, role]);

  const readOnly = role?.managed === true;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const toggle = (key: string) => set('permissions', draft.permissions.includes(key) ? draft.permissions.filter((p) => p !== key) : [...draft.permissions, key]);
  const q = search.trim().toLowerCase();
  const groups = useMemo(
    () => ROLE_PERMISSION_GROUPS.map((g) => ({ ...g, permissions: g.permissions.filter((p) => !q || p.label.toLowerCase().includes(q) || p.key.toLowerCase().includes(q)) })).filter((g) => g.permissions.length > 0),
    [q],
  );
  const dangerousOn = draft.permissions.filter((p) => DANGEROUS.has(p));
  const dirty = role
    ? draft.name !== role.name || draft.color !== role.color || draft.hoist !== role.hoist || draft.mentionable !== role.mentionable || [...draft.permissions].sort().join() !== [...role.permissions].sort().join()
    : true;

  async function save() {
    setBusy(true);
    const body = { name: draft.name.trim(), color: draft.color, hoist: draft.hoist, mentionable: draft.mentionable, permissions: draft.permissions };
    const ok = await runAction(apiFetch(role ? `/api/v1/roles/${role.id}` : '/api/v1/roles', { method: role ? 'PATCH' : 'POST', body }), role ? 'Rôle modifié.' : 'Rôle créé.', [onSaved]);
    setBusy(false);
    if (ok) onOpenChange(false);
  }

  return (
    <FormSheet open={open} onOpenChange={onOpenChange} title={role ? `Modifier « ${role.name} »` : 'Nouveau rôle'} description={role ? 'Les changements s’appliquent tout de suite sur Discord.' : 'Le rôle est créé sous celui du bot ; vous pourrez le déplacer ensuite.'} submitLabel={role ? 'Enregistrer' : 'Créer le rôle'} busyLabel="Enregistrement…" busy={busy} canSubmit={!readOnly && draft.name.trim() !== '' && dirty} onSubmit={() => void save()}>
      {readOnly && <p className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning ring-1 ring-warning/25">Rôle géré par une intégration : il ne peut pas être modifié ici.</p>}
      <fieldset disabled={readOnly} className="space-y-5 disabled:opacity-60">
        <Field label="Nom du rôle"><Input value={draft.name} maxLength={100} onChange={(e) => set('name', e.target.value)} /></Field>
        <div className="space-y-2">
          <p className="text-[13px] font-medium">Couleur</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" aria-label="Aucune couleur" aria-pressed={draft.color === 0} onClick={() => set('color', 0)} className={cn('flex h-7 w-7 items-center justify-center rounded-full border text-[10px] text-muted', draft.color === 0 ? 'border-accent ring-2 ring-accent/40' : 'border-line')}>∅</button>
            {COLOR_PRESETS.map((c) => <button key={c} type="button" aria-label={`Couleur ${c}`} aria-pressed={draft.color === fromHex(c)} onClick={() => set('color', fromHex(c))} className={cn('h-7 w-7 rounded-full border', draft.color === fromHex(c) ? 'border-fg ring-2 ring-accent/50' : 'border-line')} style={{ background: c }} />)}
            <input type="color" aria-label="Couleur personnalisée" value={draft.color ? toHex(draft.color) : '#99aab5'} onChange={(e) => set('color', fromHex(e.target.value) || 1)} className="h-8 w-10 cursor-pointer rounded-md border border-line bg-transparent p-0.5" />
            <span className="font-mono text-xs text-muted">{draft.color ? toHex(draft.color) : 'par défaut'}</span>
          </div>
        </div>
        <div className="space-y-3">
          <label className="flex items-start justify-between gap-4 text-[13px]"><span><span className="font-medium">Afficher séparément les membres</span><span className="block text-xs text-muted">Les membres de ce rôle sont regroupés dans la liste.</span></span><Switch label="Afficher séparément" checked={draft.hoist} onChange={(v) => set('hoist', v)} /></label>
          <label className="flex items-start justify-between gap-4 text-[13px]"><span><span className="font-medium">Mentionnable par tous</span><span className="block text-xs text-muted">N’importe qui peut mentionner ce rôle.</span></span><Switch label="Mentionnable" checked={draft.mentionable} onChange={(v) => set('mentionable', v)} /></label>
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-medium">Permissions <span className="font-normal text-muted tabular">({draft.permissions.length})</span></p>
            {draft.permissions.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => set('permissions', [])}>Tout décocher</Button>}
          </div>
          {dangerousOn.length > 0 && <p className="flex items-start gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning ring-1 ring-warning/25"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />Permissions sensibles actives. Seul un Super Administrateur peut en accorder de nouvelles.</p>}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-faint" aria-hidden />
            <Input className="pl-9" placeholder="Rechercher une permission…" aria-label="Rechercher une permission" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {groups.length === 0 && <p className="text-xs text-faint">Aucune permission ne correspond.</p>}
          {groups.map((g) => (
            <div key={g.id} className="rounded-lg border border-line-soft">
              <p className="border-b border-line-soft px-3 py-1.5 text-xs font-medium text-muted">{g.label}</p>
              <ul className="divide-y divide-line-soft">
                {g.permissions.map((p) => (
                  <li key={p.key} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                    <span className="min-w-0"><span>{p.label}</span>{DANGEROUS.has(p.key) && <Badge tone="warning" className="ml-2">sensible</Badge>}{p.hint && <span className="block text-xs text-muted">{p.hint}</span>}</span>
                    <Switch label={p.label} checked={draft.permissions.includes(p.key)} onChange={() => toggle(p.key)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </fieldset>
    </FormSheet>
  );
}
