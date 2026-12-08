'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Download } from 'lucide-react';
import Link from 'next/link';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { UserChip } from '@/components/UserChip';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useIdentities } from '@/lib/identities';
import { useRealtime } from '@/lib/realtime';

interface Detail {
  id: string; number: number; status: 'open' | 'closed'; openerId: string; assigneeId: string | null; subject: string | null;
  createdAt: string; closedAt: string | null; closedBy: string | null; closeReason: string | null;
  category: { name: string };
  participants: { userId: string }[];
  rating: { score: number; comment: string | null } | null;
  messages: { id: string; authorName: string; content: string; createdAt: string }[];
}

export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const { data, mutate, error } = useApi<Detail>(`/api/v1/tickets/${id}`);
  const [userId, setUserId] = useState('');
  const [assignee, setAssignee] = useState('');
  const [closing, setClosing] = useState(false);
  const identities = useIdentities([data?.openerId, data?.assigneeId, ...(data?.participants.map((p) => p.userId) ?? [])]);
  useRealtime(['ticket.updated'], () => void mutate());

  async function run(p: Promise<unknown>, ok: string) {
    try {
      await p;
      toast.success(ok);
      await mutate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action impossible.');
    }
  }

  if (error) return <p role="alert" className="text-sm text-muted">Ticket introuvable ou accès refusé.</p>;
  if (!data) return <div aria-busy="true" className="space-y-4"><Skeleton className="h-8 w-72" /><Skeleton className="h-28 rounded-xl" /><Skeleton className="h-48 rounded-xl" /></div>;
  const manage = can('ticket.manage');
  return (
    <div className="space-y-6">
      <Link href="/tickets" className="inline-flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-fg"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />Tous les tickets</Link>
      <PageHeader
        title={`Ticket #${data.number} · ${data.category.name}`}
        description={<Badge tone={data.status === 'open' ? 'success' : 'neutral'}>{data.status === 'open' ? 'Ouvert' : 'Fermé'}</Badge>}
        actions={<a className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-xs transition-colors hover:bg-hover" href={`/api/v1/tickets/${data.id}/transcript`} download><Download className="h-3.5 w-3.5" aria-hidden />Télécharger la transcription</a>}
      />

      <dl className="grid gap-4 rounded-xl border border-line bg-surface p-4 text-[13px] md:grid-cols-3">
        <div><dt className="mb-1 text-xs text-muted">Auteur</dt><dd><UserChip id={data.openerId} identity={identities[data.openerId]} link /></dd></div>
        <div><dt className="mb-1 text-xs text-muted">Pris en charge par</dt><dd>{data.assigneeId ? <UserChip id={data.assigneeId} identity={identities[data.assigneeId]} link /> : <span className="text-faint">Non assigné</span>}</dd></div>
        <div><dt className="text-xs text-muted">Ouvert le</dt><dd>{formatDate(data.createdAt)}</dd></div>
        <div className="md:col-span-3"><dt className="text-xs text-muted">Sujet</dt><dd>{data.subject ?? '—'}</dd></div>
        {data.closedAt && <div className="md:col-span-3"><dt className="text-xs text-muted">Fermé le {formatDate(data.closedAt)}</dt><dd>{data.closeReason ?? 'Sans motif'}{data.rating ? ` — note ${data.rating.score}/5` : ''}</dd></div>}
      </dl>

      {manage && (
        <section className="flex flex-wrap items-end gap-4 rounded-xl border border-line bg-surface p-4" aria-label="Actions">
          {data.status === 'open' ? (
            <>
              <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(apiFetch(`/api/v1/tickets/${id}/assign`, { method: 'POST', body: { assigneeId: assignee } }), 'Ticket assigné.'); }}>
                <label className="text-xs text-muted">Assigner (ID Discord)<Input value={assignee} onChange={(e) => setAssignee(e.target.value)} required /></label>
                <Button size="sm" type="submit">Assigner</Button>
              </form>
              <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(apiFetch(`/api/v1/tickets/${id}/participants`, { method: 'POST', body: { userId } }), 'Participant ajouté.').then(() => setUserId('')); }}>
                <label className="text-xs text-muted">Ajouter un participant (ID)<Input value={userId} onChange={(e) => setUserId(e.target.value)} required /></label>
                <Button size="sm" type="submit">Ajouter</Button>
              </form>
              <Button size="sm" variant="danger" onClick={() => setClosing(true)}>Fermer le ticket</Button>
            </>
          ) : (
            <Button size="sm" onClick={() => void run(apiFetch(`/api/v1/tickets/${id}/reopen`, { method: 'POST', body: {} }), 'Ticket rouvert.')}>Rouvrir</Button>
          )}
          {data.status === 'open' && data.participants.length > 0 && (
            <ul className="flex w-full flex-wrap gap-2 text-xs">
              {data.participants.map((p) => (
                <li key={p.userId} className="flex items-center gap-2 rounded-md border border-line px-2 py-1"><UserChip id={p.userId} identity={identities[p.userId]} />
                  <button type="button" className="rounded px-1 text-danger transition-colors hover:bg-danger/10" aria-label={`Retirer ${identities[p.userId]?.username ?? p.userId}`} onClick={() => void run(apiFetch(`/api/v1/tickets/${id}/participants/${p.userId}`, { method: 'DELETE' }), 'Participant retiré.')}>✕</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <Panel title="Conversation" bodyClassName="space-y-4">
        {data.messages.length === 0 ? <p className="text-sm text-muted">Aucun message enregistré.</p> : data.messages.map((m) => (
          <div key={m.id} className="flex gap-3 text-[13px]">
            <span aria-hidden className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-hover font-display text-[11px] font-semibold text-muted">{m.authorName.slice(0, 2).toUpperCase()}</span>
            <div className="min-w-0">
              <p><strong className="font-medium">{m.authorName}</strong> <span className="text-xs text-faint">{formatDate(m.createdAt)}</span></p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-fg/90">{m.content}</p>
            </div>
          </div>
        ))}
      </Panel>

      <ConfirmDialog
        open={closing}
        onOpenChange={setClosing}
        title="Fermer le ticket"
        description="Le salon sera supprimé après l’enregistrement de la transcription. L’auteur recevra un message privé pour noter l’échange."
        confirmLabel="Fermer"
        destructive
        onConfirm={async () => {
          await apiFetch(`/api/v1/tickets/${id}/close`, { method: 'POST', body: {} });
          toast.success('Ticket fermé.');
          await mutate();
        }}
      />
    </div>
  );
}
