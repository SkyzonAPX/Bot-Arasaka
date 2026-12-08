'use client';

import { useEffect, useState } from 'react';
import { PermissionsPanel } from '@/components/channels/PermissionsPanel';
import { SLOWMODES, kindOf, type Channel, type RoleLite } from '@/components/channels/types';
import { Field } from '@/components/Form';
import { runAction } from '@/components/messages/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api';

interface Draft { name: string; topic: string; nsfw: boolean; slowmodeSeconds: string; parentId: string; userLimit: string; bitrate: string }
const fromChannel = (c: Channel): Draft => ({ name: c.name, topic: c.topic ?? '', nsfw: c.nsfw ?? false, slowmodeSeconds: String(c.slowmodeSeconds ?? 0), parentId: c.parentId ?? '', userLimit: String(c.userLimit ?? 0), bitrate: String(c.bitrate ?? 64000) });

/** Édition d'un salon : réglages généraux (nom, sujet, catégorie, mode lent, vocal) et permissions par rôle. */
export function ChannelEditor({ channel, categories, everyoneRoleId, roles, onClose, onSaved }: { channel: Channel | null; categories: Channel[]; everyoneRoleId: string; roles: RoleLite[]; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [tab, setTab] = useState('general');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (channel) { setDraft(fromChannel(channel)); setTab('general'); } }, [channel]);
  if (!channel || !draft) return null;

  const kind = kindOf(channel);
  const isCategory = channel.type === 'category';
  const isVoice = channel.type === 'voice';
  const hasText = !isCategory && !isVoice;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  async function save() {
    if (!channel || !draft) return;
    setBusy(true);
    const before = fromChannel(channel);
    const body: Record<string, unknown> = {};
    if (draft.name.trim() !== before.name) body.name = draft.name.trim();
    if (hasText && draft.topic !== before.topic) body.topic = draft.topic;
    if (hasText && draft.nsfw !== before.nsfw) body.nsfw = draft.nsfw;
    if (hasText && draft.slowmodeSeconds !== before.slowmodeSeconds) body.slowmodeSeconds = Number(draft.slowmodeSeconds);
    if (!isCategory && draft.parentId !== before.parentId) body.parentId = draft.parentId || null;
    if (isVoice && draft.userLimit !== before.userLimit) body.userLimit = Number(draft.userLimit);
    if (isVoice && draft.bitrate !== before.bitrate) body.bitrate = Number(draft.bitrate);
    const ok = Object.keys(body).length === 0 ? true : await runAction(apiFetch(`/api/v1/channels/${channel.id}`, { method: 'PATCH', body }), 'Salon modifié.', [onSaved]);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="max-w-2xl">
        <div className="border-b border-line-soft px-6 pb-3 pt-5 pr-12">
          <DialogTitle className="font-display text-lg font-semibold tracking-tight">{isCategory ? '' : '#'}{channel.name}</DialogTitle>
          <DialogDescription className="mt-1 text-[13px] text-muted">Salon {kind === 'voice' ? 'vocal' : kind === 'category' ? '(catégorie)' : kind === 'forum' ? 'forum' : kind === 'announcement' ? 'd’annonces' : 'textuel'}. Les changements s’appliquent tout de suite sur Discord.</DialogDescription>
          <div className="mt-3 -mb-3"><Tabs label="Sections du salon" value={tab} onChange={setTab} tabs={[{ id: 'general', label: 'Général' }, { id: 'perms', label: 'Permissions' }]} /></div>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {tab === 'general' ? (
            <>
              <Field label="Nom"><Input value={draft.name} maxLength={100} onChange={(e) => set('name', e.target.value)} /></Field>
              {hasText && <Field label="Sujet" hint="Description affichée en haut du salon."><Textarea rows={3} maxLength={1024} value={draft.topic} onChange={(e) => set('topic', e.target.value)} /></Field>}
              {!isCategory && (
                <Field label="Catégorie">
                  <Select className="w-full" value={draft.parentId} onChange={(e) => set('parentId', e.target.value)}>
                    <option value="">Aucune catégorie</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </Field>
              )}
              {hasText && (
                <>
                  <Field label="Mode lent" hint="Délai minimal entre deux messages d’un même membre.">
                    <Select className="w-full" value={draft.slowmodeSeconds} onChange={(e) => set('slowmodeSeconds', e.target.value)}>
                      {SLOWMODES.map(([v, l]) => <option key={v} value={v}>{l === 'Off' ? 'Désactivé' : l}</option>)}
                    </Select>
                  </Field>
                  <label className="flex items-start justify-between gap-4 text-[13px]"><span><span className="font-medium">Salon sensible (NSFW)</span><span className="block text-xs text-muted">Avertissement d’âge avant l’accès.</span></span><Switch label="Salon NSFW" checked={draft.nsfw} onChange={(v) => set('nsfw', v)} /></label>
                </>
              )}
              {isVoice && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Limite de participants" hint="0 = illimité (99 max)."><Input type="number" min={0} max={99} value={draft.userLimit} onChange={(e) => set('userLimit', e.target.value)} /></Field>
                  <Field label="Débit audio (bits/s)" hint="8000 à 384000 selon le niveau du serveur."><Input type="number" min={8000} max={384000} step={8000} value={draft.bitrate} onChange={(e) => set('bitrate', e.target.value)} /></Field>
                </div>
              )}
            </>
          ) : (
            <PermissionsPanel channelId={channel.id} everyoneRoleId={everyoneRoleId} roles={roles} />
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-line-soft px-6 py-4">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>{tab === 'general' ? 'Annuler' : 'Fermer'}</Button>
          {tab === 'general' && <Button type="button" variant="primary" disabled={busy || draft.name.trim() === ''} onClick={() => void save()}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>}
        </div>
      </SheetContent>
    </Dialog>
  );
}
