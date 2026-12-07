'use client';

import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { ROLE_LABELS } from '@/lib/roles';

interface SessionRow { id: string; createdAt: string; lastSeenAt: string; ip: string | null; userAgent: string | null; current: boolean }

export default function AccountPage() {
  const { me } = useAuth();
  const { data, mutate } = useApi<SessionRow[]>('/api/v1/me/sessions');

  async function revoke(id: string) {
    try {
      await apiFetch(`/api/v1/me/sessions/${id}`, { method: 'DELETE' });
      toast.success('Session révoquée.');
      await mutate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Révocation impossible.');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-semibold tracking-tight">Mon compte</h1>
      <section className="rounded-xl border border-line bg-surface p-5 text-sm">
        <p className="font-medium">{me.user.globalName ?? me.user.username}</p>
        <p className="mt-1 text-muted">Rôle interne : {me.role ? <Badge tone="accent">{ROLE_LABELS[me.role] ?? me.role}</Badge> : 'aucun'}</p>
      </section>
      <section className="space-y-2" aria-label="Sessions">
        <h2 className="text-sm font-medium">Sessions actives</h2>
        <ul className="divide-y divide-line rounded-lg border border-line">
          {(data ?? []).map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate">{s.userAgent ?? 'Navigateur inconnu'} {s.current && <Badge tone="success">Cette session</Badge>}</p>
                <p className="text-xs text-muted">{s.ip ?? 'IP inconnue'} · dernière activité {formatDate(s.lastSeenAt)}</p>
              </div>
              {!s.current && <Button size="sm" variant="danger" onClick={() => void revoke(s.id)}>Révoquer</Button>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
