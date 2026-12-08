'use client';

import { Download, FileClock } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { UserChip } from '@/components/UserChip';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useIdentities } from '@/lib/identities';
import { useRealtime } from '@/lib/realtime';
import type { Page } from '@/lib/types';

const CATEGORIES: Record<string, string> = {
  member_join: 'Arrivées', member_leave: 'Départs', ban: 'Bannissements', unban: 'Débannissements', timeout: 'Exclusions', warn: 'Avertissements',
  nickname: 'Pseudonymes', member_roles: 'Rôles des membres', message_delete: 'Messages supprimés', message_edit: 'Messages modifiés',
  channel: 'Salons', server_role: 'Rôles du serveur', permissions: 'Permissions', moderator_action: 'Actions des modérateurs',
  anti_raid: 'Anti-raid', automatic: 'Actions automatiques', voice: 'Vocal',
};

interface LogRow { id: string; category: string; actorId: string | null; targetId: string | null; summary: string; createdAt: string }

export default function LogsPage() {
  const { can } = useAuth();
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [target, setTarget] = useState('');
  const [page, setPage] = useState(0);

  const params = new URLSearchParams();
  if (category) params.set('category', category);
  if (q.trim()) params.set('q', q.trim());
  if (target.trim()) params.set('targetId', target.trim());
  const { data, isLoading, mutate } = useApi<Page<LogRow>>(`/api/v1/logs?${params}&page=${page}&pageSize=50`, { keepPreviousData: true });
  useRealtime(['audit.recorded', 'sanction.created'], () => void mutate());
  const identities = useIdentities(data?.items.flatMap((r) => [r.actorId, r.targetId]) ?? []);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Logs et historique"
        description="Journal des événements du serveur : arrivées, départs, messages, salons, rôles et actions de modération. Les filtres s’appliquent aussi à l’export."
        actions={can('log.export') ? (
          <>
            <a className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-xs transition-colors hover:bg-hover" href={`/api/v1/logs/export?${params}&format=csv`}><Download className="h-3.5 w-3.5" aria-hidden />Exporter en CSV</a>
            <a className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-xs transition-colors hover:bg-hover" href={`/api/v1/logs/export?${params}&format=json`}><Download className="h-3.5 w-3.5" aria-hidden />JSON</a>
          </>
        ) : undefined}
      />
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Catégorie" value={category} onChange={(e) => { setCategory(e.target.value); setPage(0); }}>
          <option value="">Toutes les catégories</option>
          {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Input className="max-w-xs" placeholder="Rechercher dans le résumé" aria-label="Recherche" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        <Input className="max-w-xs" placeholder="Identifiant du membre" aria-label="Membre" value={target} onChange={(e) => { setTarget(e.target.value); setPage(0); }} />
      </div>
      <DataTable
        rows={data?.items}
        loading={isLoading}
        rowKey={(r) => r.id}
        storageKey="logs"
        summary={data ? `${data.total} événement${data.total > 1 ? 's' : ''}` : undefined}
        page={data ? { index: data.page, pageCount: Math.ceil(data.total / data.pageSize), onChange: setPage } : undefined}
        empty={{ icon: FileClock, title: 'Aucune entrée', description: 'Aucun événement ne correspond à ces critères.' }}
        columns={[
          { key: 'date', header: 'Date', cell: (r) => <span className="whitespace-nowrap text-muted">{formatDate(r.createdAt)}</span> },
          { key: 'cat', header: 'Catégorie', cell: (r) => <Badge>{CATEGORIES[r.category] ?? r.category}</Badge> },
          { key: 'summary', header: 'Résumé', className: 'min-w-64', cell: (r) => r.summary },
          { key: 'actor', header: 'Auteur', defaultHidden: true, cell: (r) => <UserChip id={r.actorId} identity={r.actorId ? identities[r.actorId] : undefined} link /> },
          { key: 'target', header: 'Cible', cell: (r) => <UserChip id={r.targetId} identity={r.targetId ? identities[r.targetId] : undefined} link /> },
        ]}
      />
    </div>
  );
}
