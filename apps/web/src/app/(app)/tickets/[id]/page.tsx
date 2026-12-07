'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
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

  if (error) return <p className="text-sm text-muted">Ticket introuvable ou accès refusé.</p>;
  if (!data) return null;
  const manage = can('ticket.manage');
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Ticket #{data.number} — {data.category.name}</h1>
        <Badge tone={data.status === 'open' ? 'success' : 'neutral'}>{data.status === 'open' ? 'Ouvert' : 'Fermé'}</Badge>
        <a className="ml-auto text-sm text-[#f0707f] hover:underline" href={`/api/v1/tickets/${data.id}/transcript`} download>Télécharger la transcription</a>
      </div>

      <dl className="grid gap-3 rounded-xl border border-line bg-surface p-4 text-sm md:grid-cols-3">
        <div><dt className="text-xs text-muted">Auteur</dt><dd><code>{data.openerId}</code></dd></div>
        <div><dt className="text-xs text-muted">Pris en charge par</dt><dd>{data.assigneeId ? <code>{data.assigneeId}</code> : '—'}</dd></div>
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
                <li key={p.userId} className="flex items-center gap-1 rounded border border-line px-2 py-1"><code>{p.userId}</code>
                  <button type="button" className="text-danger" aria-label={`Retirer ${p.userId}`} onClick={() => void run(apiFetch(`/api/v1/tickets/${id}/participants/${p.userId}`, { method: 'DELETE' }), 'Participant retiré.')}>✕</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-2" aria-label="Messages">
        <h2 className="text-sm font-medium">Messages</h2>
        {data.messages.length === 0 ? <p className="text-sm text-muted">Aucun message enregistré.</p> : data.messages.map((m) => (
          <div key={m.id} className="rounded-md border border-line bg-surface p-3 text-sm">
            <p className="text-xs text-muted"><strong className="text-fg">{m.authorName}</strong> · {formatDate(m.createdAt)}</p>
            <p className="mt-1 whitespace-pre-wrap break-words">{m.content}</p>
          </div>
        ))}
      </section>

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
