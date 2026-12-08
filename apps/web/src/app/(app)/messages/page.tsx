'use client';

import { MessageSquareText, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useApi, useRoleNames } from '@/lib/hooks';

interface Channel { id: string; name: string; type: string }
interface Scheduled { id: string; channelId: string; content: string | null; runAt: string; enabled: boolean; sentAt: string | null }
interface RolePanel { id: string; channelId: string; title: string; mode: string; roles: { roleId: string; label: string }[] }
interface PollRow { id: string; question: string; status: 'open' | 'closed'; closesAt: string | null; result: { options: { label: string; votes: number }[]; total: number } }
interface Cfg { messages: { welcome: Auto; leave: Auto } }
interface Auto { enabled: boolean; channelId: string | null; message: string; asEmbed: boolean }

export default function MessagesPage() {
  const { data: chans } = useApi<{ channels: Channel[] }>('/api/v1/channels');
  const { data: sched, mutate: refreshSched } = useApi<{ items: Scheduled[] }>('/api/v1/messages/scheduled');
  const { data: panels, mutate: refreshPanels } = useApi<{ items: RolePanel[] }>('/api/v1/role-panels');
  const { data: polls, mutate: refreshPolls } = useApi<{ items: PollRow[] }>('/api/v1/polls');
  const { data: cfg, mutate: refreshCfg } = useApi<Cfg>('/api/v1/config');
  const roleNames = useRoleNames();
  const textChans = chans?.channels.filter((c) => c.type === 'text') ?? [];
  const chanName = (id: string) => textChans.find((c) => c.id === id)?.name ?? id;

  const [toDelete, setToDelete] = useState<{ kind: 'sched' | 'panel'; id: string } | null>(null);
  const [edit, setEdit] = useState<{ id: string; value: string } | null>(null);
  const [panelForm, setPanelForm] = useState({ channelId: '', mode: 'buttons', title: '', roleIds: [] as string[] });
  const [pollForm, setPollForm] = useState({ channelId: '', question: '', options: '', hours: '' });

  async function run(p: Promise<unknown>, ok: string, refresh: (() => Promise<unknown>)[]) {
    try {
      await p;
      toast.success(ok);
      await Promise.all(refresh.map((r) => r()));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action impossible.');
    }
  }

  const saveAuto = (kind: 'welcome' | 'leave', patch: Partial<Auto>) =>
    run(apiFetch('/api/v1/config/messages', { method: 'PUT', body: { [kind]: { ...cfg?.messages[kind], ...patch } } }), 'Configuration enregistrée.', [refreshCfg]);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Messages"
        description="Annonces programmées, panneaux de rôles, sondages, et messages de bienvenue ou de départ."
        actions={<Link href="/messages/new" className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-xs font-medium text-white transition-colors hover:brightness-110"><Plus className="h-3.5 w-3.5" aria-hidden />Nouveau message</Link>}
      />

      <section className="space-y-2" aria-label="Annonces programmées">
        <h2 className="font-display text-[15px] font-medium">Annonces programmées</h2>
        <DataTable
          rows={sched?.items}
          rowKey={(m) => m.id}
          empty={{ icon: MessageSquareText, title: 'Aucune annonce', description: 'Programmez un message depuis « Nouveau message ».' }}
          columns={[
            { key: 'c', header: 'Salon', cell: (m) => `#${chanName(m.channelId)}` },
            { key: 't', header: 'Aperçu', cell: (m) => (m.content ?? 'Embed').slice(0, 60) },
            { key: 'd', header: 'Envoi', cell: (m) => (edit?.id === m.id ? (
              <span className="flex gap-1"><Input type="datetime-local" value={edit.value} onChange={(e) => setEdit({ id: m.id, value: e.target.value })} />
                <Button size="sm" onClick={() => void run(apiFetch(`/api/v1/messages/scheduled/${m.id}`, { method: 'PATCH', body: { runAt: new Date(edit.value).toISOString() } }), 'Date modifiée.', [refreshSched]).then(() => setEdit(null))}>OK</Button></span>
            ) : formatDate(m.runAt)) },
            { key: 's', header: 'État', cell: (m) => (m.sentAt ? <Badge tone="success">Envoyée</Badge> : m.enabled ? <Badge tone="warning">Programmée</Badge> : <Badge tone="neutral">Désactivée</Badge>) },
            { key: 'a', header: '', cell: (m) => (m.sentAt ? <Button size="sm" variant="danger" onClick={() => setToDelete({ kind: 'sched', id: m.id })}>Supprimer</Button> : (
              <span className="flex gap-1">
                <Button size="sm" variant="secondary" onClick={() => setEdit({ id: m.id, value: '' })}>Modifier la date</Button>
                <Button size="sm" variant="secondary" onClick={() => void run(apiFetch(`/api/v1/messages/scheduled/${m.id}`, { method: 'PATCH', body: { enabled: !m.enabled } }), 'Annonce mise à jour.', [refreshSched])}>{m.enabled ? 'Désactiver' : 'Activer'}</Button>
                <Button size="sm" variant="danger" onClick={() => setToDelete({ kind: 'sched', id: m.id })}>Supprimer</Button>
              </span>
            )) },
          ]}
        />
      </section>

      <section className="space-y-3" aria-label="Panneaux de rôles">
        <h2 className="font-display text-[15px] font-medium">Panneaux de rôles</h2>
        <DataTable
          rows={panels?.items}
          rowKey={(p) => p.id}
          empty={{ icon: MessageSquareText, title: 'Aucun panneau', description: 'Créez un panneau pour que les membres choisissent leurs rôles.' }}
          columns={[
            { key: 't', header: 'Titre', cell: (p) => p.title },
            { key: 'c', header: 'Salon', cell: (p) => `#${chanName(p.channelId)}` },
            { key: 'm', header: 'Mode', cell: (p) => (p.mode === 'menu' ? 'Menu' : 'Boutons') },
            { key: 'r', header: 'Rôles', cell: (p) => p.roles.map((r) => r.label).join(', ') },
            { key: 'x', header: '', cell: (p) => <Button size="sm" variant="danger" onClick={() => setToDelete({ kind: 'panel', id: p.id })}>Supprimer</Button> },
          ]}
        />
        <form className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-4" onSubmit={(e) => {
          e.preventDefault();
          void run(apiFetch('/api/v1/role-panels', { method: 'POST', body: { channelId: panelForm.channelId, mode: panelForm.mode, title: panelForm.title || undefined, roles: panelForm.roleIds.map((roleId) => ({ roleId, label: roleNames[roleId] ?? roleId })) } }), 'Panneau publié.', [refreshPanels]);
        }}>
          <p className="w-full text-[13px] font-medium">Nouveau panneau de rôles</p>
          <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Salon<Select required  value={panelForm.channelId} onChange={(e) => setPanelForm({ ...panelForm, channelId: e.target.value })}><option value="">Choisir…</option>{textChans.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</Select></label>
          <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Mode<Select  value={panelForm.mode} onChange={(e) => setPanelForm({ ...panelForm, mode: e.target.value })}><option value="buttons">Boutons</option><option value="menu">Menu déroulant</option></Select></label>
          <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Titre<Input value={panelForm.title} onChange={(e) => setPanelForm({ ...panelForm, title: e.target.value })} maxLength={100} /></label>
          <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Rôles (Ctrl/Cmd pour plusieurs)
            <select multiple required className="block h-28 w-56 rounded-md border border-line bg-surface p-1 text-[13px] text-fg" value={panelForm.roleIds} onChange={(e) => setPanelForm({ ...panelForm, roleIds: [...e.target.selectedOptions].map((o) => o.value) })}>
              {Object.entries(roleNames).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
            </select>
          </label>
          <Button type="submit" size="sm">Publier le panneau</Button>
        </form>
      </section>

      <section className="space-y-3" aria-label="Sondages">
        <h2 className="font-display text-[15px] font-medium">Sondages</h2>
        <DataTable
          rows={polls?.items}
          rowKey={(p) => p.id}
          empty={{ icon: MessageSquareText, title: 'Aucun sondage', description: 'Lancez un sondage ci-dessous.' }}
          columns={[
            { key: 'q', header: 'Question', cell: (p) => p.question },
            { key: 's', header: 'État', cell: (p) => <Badge tone={p.status === 'open' ? 'success' : 'neutral'}>{p.status === 'open' ? 'Ouvert' : 'Clos'}</Badge> },
            { key: 'r', header: 'Résultats', cell: (p) => `${p.result.total} vote(s) — ${p.result.options.map((o) => `${o.label}: ${o.votes}`).join(' · ')}` },
            { key: 'e', header: 'Fin', cell: (p) => (p.closesAt ? formatDate(p.closesAt) : '—') },
            { key: 'a', header: '', cell: (p) => (p.status === 'open' ? <Button size="sm" variant="secondary" onClick={() => void run(apiFetch(`/api/v1/polls/${p.id}/close`, { method: 'POST', body: {} }), 'Sondage clos.', [refreshPolls])}>Clore</Button> : null) },
          ]}
        />
        <form className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-4" onSubmit={(e) => {
          e.preventDefault();
          const hours = Number(pollForm.hours);
          void run(apiFetch('/api/v1/polls', { method: 'POST', body: { channelId: pollForm.channelId, question: pollForm.question, options: pollForm.options.split('\n').map((o) => o.trim()).filter(Boolean), ...(hours > 0 ? { durationMs: Math.round(hours * 3_600_000) } : {}) } }), 'Sondage publié.', [refreshPolls]).then(() => setPollForm({ ...pollForm, question: '', options: '' }));
        }}>
          <p className="w-full text-[13px] font-medium">Nouveau sondage</p>
          <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Salon<Select required  value={pollForm.channelId} onChange={(e) => setPollForm({ ...pollForm, channelId: e.target.value })}><option value="">Choisir…</option>{textChans.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</Select></label>
          <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Question<Input required value={pollForm.question} maxLength={200} onChange={(e) => setPollForm({ ...pollForm, question: e.target.value })} /></label>
          <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Options (une par ligne, 2 à 10)<textarea required rows={3} className="block w-64 rounded-md border border-line bg-surface p-2 text-[13px] text-fg placeholder:text-faint hover:border-faint/60 focus-visible:border-accent/60" value={pollForm.options} onChange={(e) => setPollForm({ ...pollForm, options: e.target.value })} /></label>
          <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Durée (heures, vide = manuel)<Input type="number" min="0.02" step="any" value={pollForm.hours} onChange={(e) => setPollForm({ ...pollForm, hours: e.target.value })} /></label>
          <Button type="submit" size="sm">Lancer le sondage</Button>
        </form>
      </section>

      {cfg && (
        <section className="space-y-3" aria-label="Bienvenue et départ">
          <h2 className="font-display text-[15px] font-medium">Bienvenue et départ</h2>
          <p className="text-xs text-muted">Variables : {'{user}'} (mention), {'{username}'}, {'{server}'}, {'{memberCount}'}.</p>
          {(['welcome', 'leave'] as const).map((kind) => (
            <AutoMessageForm key={kind} label={kind === 'welcome' ? 'Message de bienvenue' : 'Message de départ'} value={cfg.messages[kind]} channels={textChans} onSave={(patch) => saveAuto(kind, patch)} />
          ))}
        </section>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Confirmer la suppression"
        description={toDelete?.kind === 'panel' ? 'Le panneau et son message Discord seront supprimés.' : 'L’annonce sera supprimée définitivement.'}
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          await apiFetch(toDelete.kind === 'panel' ? `/api/v1/role-panels/${toDelete.id}` : `/api/v1/messages/scheduled/${toDelete.id}`, { method: 'DELETE' });
          toast.success('Supprimé.');
          await Promise.all([refreshSched(), refreshPanels()]);
        }}
      />
    </div>
  );
}

function AutoMessageForm({ label, value, channels, onSave }: { label: string; value: Auto; channels: Channel[]; onSave: (patch: Partial<Auto>) => Promise<unknown> }) {
  const [draft, setDraft] = useState(value);
  return (
    <form className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-4" onSubmit={(e) => { e.preventDefault(); void onSave(draft); }}>
      <span className="flex items-center gap-2 text-[13px] font-medium"><Switch label={label} checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} />{label}</span>
      <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Salon<Select  value={draft.channelId ?? ''} onChange={(e) => setDraft({ ...draft, channelId: e.target.value || null })}><option value="">Aucun</option>{channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</Select></label>
      <label className="min-w-64 flex-1 text-xs text-muted">Texte<Input value={draft.message} maxLength={1500} onChange={(e) => setDraft({ ...draft, message: e.target.value })} /></label>
      <span className="flex items-center gap-2 text-xs text-muted"><Switch label="Envoyer en embed" checked={draft.asEmbed} onChange={(v) => setDraft({ ...draft, asEmbed: v })} />en embed</span>
      <Button size="sm" type="submit">Enregistrer</Button>
    </form>
  );
}
