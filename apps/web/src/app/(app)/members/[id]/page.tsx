'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MemberActions } from '@/components/MemberActions';
import { MemberCard } from '@/components/MemberCard';
import { SanctionTable } from '@/components/SanctionTable';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi, useRoleNames } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import type { MemberProfile, SanctionRow } from '@/lib/types';

export default function MemberProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const roleNames = useRoleNames();
  const { data, error, mutate } = useApi<MemberProfile>(`/api/v1/members/${id}`);
  const [revert, setRevert] = useState<SanctionRow | null>(null);
  useRealtime(['sanction.created', 'sanction.reverted'], () => void mutate());

  if (error) return <p role="alert" className="text-sm text-danger">{error instanceof Error ? error.message : 'Membre introuvable.'}</p>;
  if (!data) return <Skeleton className="h-64 w-full" />;
  const timedOut = !!data.timeoutUntil && new Date(data.timeoutUntil) > new Date();

  return (
    <div className="space-y-6">
      <MemberCard profile={data} roleNames={roleNames} />
      <section aria-label="Actions rapides" className="space-y-2">
        <h2 className="text-sm font-medium">Actions</h2>
        <MemberActions userId={data.userId} present={data.present} banned={data.banned} timedOut={timedOut} can={can} onDone={() => void mutate()} />
      </section>
      {data.sanctions && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Sanctions</h2>
          <SanctionTable rows={data.sanctions} canRevert={can('sanction.revert')} onRevert={setRevert} />
        </section>
      )}
      {data.notes && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Notes internes</h2>
          {data.notes.length === 0 ? (
            <p className="text-sm text-muted">Aucune note.</p>
          ) : (
            <ul className="space-y-2">
              {data.notes.map((n) => (
                <li key={n.id} className="rounded-lg border border-line bg-surface p-3 text-sm">
                  <p className="whitespace-pre-wrap">{n.content}</p>
                  <p className="mt-1 text-xs text-muted">
                    <span className="font-mono">{n.authorId}</span> · {formatDate(n.createdAt)}
                    <button
                      className="ml-3 text-danger hover:underline"
                      onClick={() =>
                        void apiFetch(`/api/v1/notes/${n.id}`, { method: 'DELETE' })
                          .then(() => mutate())
                          .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Suppression impossible.'))
                      }
                    >
                      Supprimer
                    </button>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <ConfirmDialog
        open={revert !== null}
        onOpenChange={(o) => !o && setRevert(null)}
        title={`Annuler le cas n°${revert?.caseNumber ?? ''}`}
        description="La sanction sera levée sur Discord lorsque c’est possible et marquée comme annulée."
        confirmLabel="Annuler la sanction"
        onConfirm={async () => {
          if (!revert) return;
          await apiFetch(`/api/v1/sanctions/${revert.id}/revert`, { method: 'POST', body: {} });
          toast.success('Sanction annulée.');
          await mutate();
        }}
      />
    </div>
  );
}
