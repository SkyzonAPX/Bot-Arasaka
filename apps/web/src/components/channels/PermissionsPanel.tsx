'use client';

import { CHANNEL_PERMISSION_DEFS } from '@arasaka/shared';
import { Check, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { runAction } from '@/components/messages/shared';
import type { RoleLite } from '@/components/channels/types';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

type State = 'allow' | 'inherit' | 'deny';
interface Overwrite { id: string; kind: 'role' | 'member'; allow: string[]; deny: string[] }

const PRESETS: { label: string; hint: string; set: Record<string, State> }[] = [
  { label: 'Lecture seule', hint: 'Voit et lit, mais n’écrit pas', set: { ViewChannel: 'allow', ReadMessageHistory: 'allow', SendMessages: 'deny', AddReactions: 'deny', CreatePublicThreads: 'deny' } },
  { label: 'Accès complet', hint: 'Voit, lit et écrit', set: { ViewChannel: 'allow', ReadMessageHistory: 'allow', SendMessages: 'allow' } },
  { label: 'Masquer le salon', hint: 'Ne voit pas le salon', set: { ViewChannel: 'deny' } },
];

const toDraft = (o?: Overwrite): Record<string, State> => Object.fromEntries(CHANNEL_PERMISSION_DEFS.map((p) => [p.key, o?.allow.includes(p.key) ? 'allow' : o?.deny.includes(p.key) ? 'deny' : 'inherit'])) as Record<string, State>;

/** Permissions par rôle sur un salon : chaque droit est autorisé, refusé ou hérité (comme dans Discord). */
export function PermissionsPanel({ channelId, everyoneRoleId, roles }: { channelId: string; everyoneRoleId: string; roles: RoleLite[] }) {
  const { data, mutate } = useApi<{ overwrites: Overwrite[] }>(`/api/v1/channels/${channelId}/permissions`);
  const [target, setTarget] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, State>>(toDraft());
  const [busy, setBusy] = useState(false);
  const all: RoleLite[] = [{ id: everyoneRoleId, name: '@everyone', color: 0 }, ...roles];
  const nameOf = (id: string) => all.find((r) => r.id === id)?.name ?? `Membre ${id}`;
  const overwrites = data?.overwrites ?? [];
  const current = overwrites.find((o) => o.id === target);

  useEffect(() => { if (data && target === null) setTarget(data.overwrites.find((o) => o.id === everyoneRoleId)?.id ?? data.overwrites[0]?.id ?? everyoneRoleId); }, [data, target, everyoneRoleId]);
  useEffect(() => { setDraft(toDraft(current)); }, [target, current?.allow.join(), current?.deny.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const free = all.filter((r) => !overwrites.some((o) => o.id === r.id));
  const isMember = overwrites.find((o) => o.id === target)?.kind === 'member';
  const changed = JSON.stringify(draft) !== JSON.stringify(toDraft(current));

  async function save() {
    if (!target) return;
    setBusy(true);
    const allow = Object.entries(draft).filter(([, s]) => s === 'allow').map(([k]) => k);
    const deny = Object.entries(draft).filter(([, s]) => s === 'deny').map(([k]) => k);
    await runAction(apiFetch(`/api/v1/channels/${channelId}/permissions/${target}`, { method: 'PUT', body: { allow, deny } }), 'Permissions enregistrées.', [mutate]);
    setBusy(false);
  }
  async function reset() {
    if (!target) return;
    setBusy(true);
    await runAction(apiFetch(`/api/v1/channels/${channelId}/permissions/${target}`, { method: 'DELETE' }), 'Surcharge retirée.', [mutate]);
    setBusy(false);
  }

  if (!data) return <Skeleton className="h-64 w-full rounded-xl" />;
  return (
    <div className="grid gap-4 md:grid-cols-[13rem_1fr]">
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted">Rôles et membres</p>
        <ul className="space-y-1">
          {overwrites.map((o) => (
            <li key={o.id}><button type="button" onClick={() => setTarget(o.id)} className={cn('w-full truncate rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors', target === o.id ? 'bg-hover text-fg' : 'text-muted hover:bg-hover/60 hover:text-fg')}>{nameOf(o.id)}</button></li>
          ))}
          {target && !overwrites.some((o) => o.id === target) && <li><span className="block truncate rounded-md bg-hover px-2.5 py-1.5 text-[13px]">{nameOf(target)} <span className="text-xs text-muted">(nouveau)</span></span></li>}
        </ul>
        {free.length > 0 && (
          <Select className="w-full" value="" onChange={(e) => e.target.value && setTarget(e.target.value)} aria-label="Ajouter un rôle">
            <option value="">+ Ajouter un rôle…</option>
            {free.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        )}
      </div>
      <div className="space-y-3">
        {!target ? <p className="text-sm text-muted">Choisissez un rôle.</p> : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => <Button key={p.label} type="button" size="sm" variant="secondary" title={p.hint} disabled={isMember} onClick={() => setDraft({ ...toDraft(), ...p.set })}>{p.label}</Button>)}
            </div>
            {isMember && <p className="text-xs text-muted">Surcharge propre à un membre : seule la réinitialisation est proposée ici.</p>}
            <ul className="divide-y divide-line-soft rounded-lg border border-line-soft">
              {CHANNEL_PERMISSION_DEFS.map((p) => (
                <li key={p.key} className="flex items-center justify-between gap-3 px-3 py-1.5 text-[13px]">
                  <span>{p.label}</span>
                  <span role="group" aria-label={p.label} className="flex overflow-hidden rounded-md border border-line">
                    {([['deny', X, 'Refuser', 'bg-danger/20 text-danger'], ['inherit', Minus, 'Hériter', 'bg-hover text-fg'], ['allow', Check, 'Autoriser', 'bg-success/20 text-success']] as const).map(([state, Icon, label, on]) => (
                      <button key={state} type="button" aria-label={`${label} : ${p.label}`} aria-pressed={draft[p.key] === state} disabled={isMember} onClick={() => setDraft((d) => ({ ...d, [p.key]: state }))} className={cn('flex h-7 w-8 items-center justify-center transition-colors disabled:opacity-50', draft[p.key] === state ? on : 'text-faint hover:text-fg')}><Icon className="h-3.5 w-3.5" aria-hidden /></button>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2">
              {current && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void reset()}><RotateCcw className="h-4 w-4" aria-hidden />Retirer la surcharge</Button>}
              {!isMember && <Button type="button" size="sm" variant="primary" disabled={busy || !changed} onClick={() => void save()}><Plus className="h-4 w-4" aria-hidden />Enregistrer</Button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
