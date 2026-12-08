'use client';

import { Lightbulb, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { SanctionTable } from '@/components/SanctionTable';
import { UserChip } from '@/components/UserChip';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import type { MemberView, Page, SanctionRow } from '@/lib/types';
import { apiFetch } from '@/lib/api';
import { toast } from 'sonner';

export default function ModerationPage() {
  const router = useRouter();
  const { can } = useAuth();
  const [query, setQuery] = useState('');
  const { data: active, mutate } = useApi<Page<SanctionRow>>(can('sanction.view') ? '/api/v1/sanctions?status=ACTIVE&pageSize=25' : null);
  const { data: found } = useApi<Page<MemberView>>(query.trim().length >= 2 ? `/api/v1/members?query=${encodeURIComponent(query.trim())}&pageSize=8` : null);
  useRealtime(['sanction.created', 'sanction.reverted'], () => void mutate());

  return (
    <div className="space-y-6">
      <PageHeader
        title="Modération"
        description="Trouvez un membre pour agir sur lui, et suivez les sanctions en cours."
        actions={can('sanction.view') ? <Link href="/moderation/insights" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-xs text-fg transition-colors hover:bg-hover"><Lightbulb className="h-3.5 w-3.5" aria-hidden />Intelligence de modération</Link> : undefined}
      />
      <section className="space-y-3" aria-label="Trouver un membre">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" aria-hidden />
          <Input className="pl-9" placeholder="Agir sur un membre : nom ou identifiant" aria-label="Rechercher un membre" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {found && (found.items.length === 0 ? (
          <EmptyState icon={Search} title="Aucun membre trouvé" />
        ) : (
          <ul className="max-w-md divide-y divide-line-soft overflow-hidden rounded-xl border border-line animate-fade-in">
            {found.items.map((m) => (
              <li key={m.userId}>
                <button className="flex w-full items-center px-4 py-2 text-left transition-colors hover:bg-surface focus-visible:bg-surface" onClick={() => router.push(`/members/${m.userId}`)}>
                  <UserChip id={m.userId} identity={{ userId: m.userId, username: m.username, displayName: m.displayName ?? null, avatar: m.avatar ?? null }} />
                </button>
              </li>
            ))}
          </ul>
        ))}
      </section>
      {can('sanction.view') && (
        <section className="space-y-2" aria-label="Sanctions actives">
          <h2 className="font-display text-[15px] font-medium">Sanctions actives</h2>
          <SanctionTable
            rows={active?.items}
            loading={!active}
            canRevert={can('sanction.revert')}
            onRevert={(r) =>
              void apiFetch(`/api/v1/sanctions/${r.id}/revert`, { method: 'POST', body: {} })
                .then(() => { toast.success('Sanction annulée.'); return mutate(); })
                .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Annulation impossible.'))
            }
          />
        </section>
      )}
    </div>
  );
}
