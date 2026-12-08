'use client';

import { CalendarClock, Hash, Megaphone, Plus, Power, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { TabIntro, runAction, useTextChannels } from '@/components/messages/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export interface Scheduled { id: string; channelId: string; content: string | null; runAt: string; enabled: boolean; sentAt: string | null }

const NewLink = () => (
  <Link href="/messages/new" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3.5 text-[13px] font-medium text-accent-fg transition-colors hover:bg-accent/88">
    <Plus className="h-4 w-4" aria-hidden />Nouveau message
  </Link>
);

export function ScheduledTab() {
  const { data, mutate } = useApi<{ items: Scheduled[] }>('/api/v1/messages/scheduled');
  const { name } = useTextChannels();
  const [edit, setEdit] = useState<{ id: string; value: string } | null>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);
  const items = data?.items;

  const patch = (id: string, body: object, ok: string) => runAction(apiFetch(`/api/v1/messages/scheduled/${id}`, { method: 'PATCH', body }), ok, [mutate]);

  return (
    <div className="space-y-4">
      <TabIntro title="Annonces programmées" description="Messages et embeds qui partent automatiquement à la date choisie." action={<NewLink />} />
      {!items ? (
        <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon={Megaphone} title="Aucune annonce programmée" description="Composez un message, choisissez une date d’envoi, et il partira tout seul." action={<NewLink />} />
      ) : (
        <ul className="space-y-3">
          {items.map((m) => (
            <li key={m.id} className="rounded-xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {m.sentAt ? <Badge tone="success">Envoyée</Badge> : m.enabled ? <Badge tone="warning">Programmée</Badge> : <Badge tone="neutral">Désactivée</Badge>}
                    <span className="inline-flex items-center gap-1 text-xs text-muted"><Hash className="h-3.5 w-3.5" aria-hidden />{name(m.channelId)}</span>
                    <span className="inline-flex items-center gap-1 text-xs text-muted tabular"><CalendarClock className="h-3.5 w-3.5" aria-hidden />{m.sentAt ? `envoyée le ${formatDate(m.sentAt)}` : formatDate(m.runAt)}</span>
                  </div>
                  <p className="line-clamp-2 text-[13px]">{m.content?.trim() || <span className="text-muted">Message avec embed</span>}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {!m.sentAt && (
                    <>
                      <Button size="sm" variant="secondary" onClick={() => setEdit(edit?.id === m.id ? null : { id: m.id, value: '' })}>Changer la date</Button>
                      <Button size="sm" variant="ghost" onClick={() => void patch(m.id, { enabled: !m.enabled }, 'Annonce mise à jour.')}><Power className="h-4 w-4" aria-hidden />{m.enabled ? 'Désactiver' : 'Activer'}</Button>
                    </>
                  )}
                  <Button size="sm" variant="ghost" aria-label="Supprimer l’annonce" className="text-danger hover:text-danger" onClick={() => setToDelete(m.id)}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                </div>
              </div>
              {edit?.id === m.id && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                  <Input type="datetime-local" className="w-auto" value={edit.value} onChange={(e) => setEdit({ id: m.id, value: e.target.value })} aria-label="Nouvelle date d’envoi" />
                  <Button size="sm" variant="primary" disabled={!edit.value} onClick={() => void patch(m.id, { runAt: new Date(edit.value).toISOString() }, 'Date modifiée.').then((ok) => ok && setEdit(null))}>Enregistrer la date</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Supprimer cette annonce ?"
        description="L’annonce sera supprimée définitivement."
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          await apiFetch(`/api/v1/messages/scheduled/${toDelete}`, { method: 'DELETE' });
          await mutate();
        }}
      />
    </div>
  );
}
