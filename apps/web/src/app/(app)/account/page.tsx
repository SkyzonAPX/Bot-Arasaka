'use client';

import { toast } from 'sonner';
import { Laptop } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { Avatar } from '@/components/ui/avatar';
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
      <PageHeader title="Mon compte" description="Votre identité Discord et les appareils connectés au tableau de bord." />
      <Panel className="max-w-2xl">
        <div className="flex items-center gap-4">
          <Avatar src={me.user.avatar ? `https://cdn.discordapp.com/avatars/${me.user.id}/${me.user.avatar}.png?size=128` : null} name={me.user.globalName ?? me.user.username} size="lg" />
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold">{me.user.globalName ?? me.user.username}</p>
            <p className="text-xs text-muted">@{me.user.username}</p>
            <p className="mt-2 text-[13px] text-muted">Rôle interne : {me.role ? <Badge tone="accent">{ROLE_LABELS[me.role] ?? me.role}</Badge> : 'aucun'}</p>
          </div>
        </div>
      </Panel>
      <section className="space-y-2" aria-label="Sessions">
        <h2 className="font-display text-[15px] font-medium">Sessions actives</h2>
        <ul className="max-w-2xl divide-y divide-line-soft overflow-hidden rounded-xl border border-line">
          {(data ?? []).map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-4 px-4 py-3 text-[13px]">
              <Laptop className="h-4 w-4 shrink-0 text-faint" aria-hidden />
              <div className="min-w-0 flex-1">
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
