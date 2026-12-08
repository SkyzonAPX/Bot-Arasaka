'use client';

import { MessageSquare, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import useSWRInfinite from 'swr/infinite';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MemberMessagePurge } from '@/components/MemberMessagePurge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { EmptyState } from '@/components/EmptyState';
import { StatCard } from '@/components/StatCard';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import type { ActivitySummary, Analytics } from '@/lib/types';

/** Messages enregistrés : métadonnées seulement (volumes, salons, horaires) — jamais le contenu. */
export function Messages({ userId, channelNames }: { userId: string; channelNames: Record<string, string> }) {
  const { data: s } = useApi<ActivitySummary>(`/api/v1/members/${userId}/activity`);
  // La période doit rester stable entre deux rendus : sinon la clé SWR change à chaque rendu
  // (timestamp à la milliseconde) et la requête repart en boucle, d'où le chargement infini.
  const [from, to] = useMemo(() => {
    const end = new Date();
    end.setMinutes(0, 0, 0);
    return [new Date(end.getTime() - 30 * 86_400_000).toISOString(), end.toISOString()];
  }, []);
  const { data: a } = useApi<Analytics>(`/api/v1/members/${userId}/analytics?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  if (!s || !a) return <Skeleton className="h-40 w-full" />;
  if (s.messageCount === 0 && a.messages.total === 0) {
    return <EmptyState icon={MessageSquare} title="Aucun message observé" description={s.observedSince ? `Observé depuis le ${formatDate(s.observedSince)}.` : 'Le bot n’enregistre que les messages envoyés après son installation, et uniquement leurs métadonnées.'} />;
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Messages observés (total)" value={s.messageCount} />
        <StatCard label="30 derniers jours" value={s.messagesLast30Days} />
        <StatCard label="7 derniers jours" value={s.messagesLast7Days} />
      </div>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Salons les plus utilisés (30 jours)</h3>
        <ul className="space-y-1 text-sm">{a.messages.topChannels.map((c) => <li key={c.channelId}>#{channelNames[c.channelId] ?? c.channelId} — {c.count}</li>)}</ul>
      </section>
      <MessageList userId={userId} channelNames={channelNames} />
    </div>
  );
}

interface StoredMessage { id: string; messageId: string; channelId: string; content: string; edits: { at: string; content: string }[]; createdAt: string; deletedAt: string | null }
interface MessagePage { items: StoredMessage[]; nextBefore: string | null; loggingEnabled: boolean; logging: { enabled: boolean; logMessages: boolean } }

/** Derniers messages conservés (contenu inclus) : réservé aux rôles autorisés, chaque consultation est tracée. */
function MessageList({ userId, channelNames }: { userId: string; channelNames: Record<string, string> }) {
  const { can } = useAuth();
  const canDelete = can('message.purge');
  const [toDelete, setToDelete] = useState<StoredMessage | null>(null);
  const { data, error, size, setSize, isLoading, isValidating, mutate } = useSWRInfinite<MessagePage>(
    (index, prev: MessagePage | null) => {
      if (prev && !prev.nextBefore) return null;
      const p = new URLSearchParams({ limit: '30' });
      if (prev?.nextBefore) p.set('before', prev.nextBefore);
      return `/api/v1/members/${userId}/messages?${p}`;
    },
    (url: string) => apiFetch<MessagePage>(url),
    // Toujours relire la première page : sinon un état « journalisation désactivée » resterait en cache après activation.
    { revalidateOnMount: true, revalidateOnFocus: true },
  );
  if (error) return null; // droit `log.read` absent : la section n'est pas proposée
  if (isLoading) return <Skeleton className="h-32 w-full" />;
  const items = data?.flatMap((p) => p.items) ?? [];
  const more = data?.at(-1)?.nextBefore;
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Messages conservés</h3>
        {canDelete && <MemberMessagePurge userId={userId} onDone={() => void mutate()} />}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted">
          {data?.[0]?.loggingEnabled === false
            ? <>{data[0].logging.enabled ? 'Le contenu des messages n’est pas conservé' : 'La journalisation est désactivée'} : activez-le dans <Link href="/config" className="text-fg underline underline-offset-2">Configuration → Journalisation</Link> (puis « Enregistrer la journalisation »). Seuls les messages envoyés après l’activation sont conservés.</>
            : 'Aucun message conservé pour ce membre pour l’instant (seuls les messages envoyés depuis l’activation sont enregistrés ; salons de tickets et salons exemptés exclus).'}
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((m) => (
            <li key={m.id} className="rounded-md border border-line p-3 text-sm">
              <div className="mb-1 flex flex-wrap gap-x-2 text-xs text-muted">
                <span>#{channelNames[m.channelId] ?? m.channelId}</span>
                <span>{formatDate(m.createdAt)}</span>
                {m.edits.length > 0 && <span>modifié {m.edits.length}×</span>}
                {m.deletedAt && <span className="text-danger">supprimé le {formatDate(m.deletedAt)}</span>}
                {canDelete && !m.deletedAt && <button type="button" onClick={() => setToDelete(m)} className="ml-auto inline-flex items-center gap-1 text-danger hover:underline"><Trash2 className="h-3.5 w-3.5" aria-hidden />Supprimer</button>}
              </div>
              <p className="whitespace-pre-wrap break-words">{m.content}</p>
              {m.edits.length > 0 && (
                <details className="mt-1 text-xs text-muted">
                  <summary className="cursor-pointer">Versions précédentes</summary>
                  <ul className="mt-1 space-y-1">
                    {m.edits.map((e, i) => <li key={i} className="whitespace-pre-wrap break-words">{formatDate(e.at)} — {e.content}</li>)}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {more && <Button variant="secondary" disabled={isValidating} onClick={() => void setSize(size + 1)}>{isValidating ? 'Chargement…' : 'Charger plus'}</Button>}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Supprimer ce message ?"
        description="Le message sera supprimé sur Discord. Action irréversible, tracée dans le journal d’audit."
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          await apiFetch(`/api/v1/members/${userId}/messages/${toDelete.messageId}`, { method: 'DELETE' });
          toast.success('Message supprimé.');
          await mutate();
        }}
      />
      <p className="text-xs text-muted">Consultation tracée dans le journal d’audit. Les messages sont purgés selon la durée de rétention configurée.</p>
    </section>
  );
}
