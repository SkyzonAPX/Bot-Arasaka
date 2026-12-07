'use client';

import { Download, FileClock } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '@/components/DataTable';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Logs et historique</h1>
        {can('log.export') && (
          <div className="flex gap-2 text-sm">
            <a className="inline-flex items-center gap-1 rounded-md border border-line px-3 py-1.5 hover:bg-hover" href={`/api/v1/logs/export?${params}&format=csv`}><Download className="h-4 w-4" aria-hidden />CSV</a>
            <a className="inline-flex items-center gap-1 rounded-md border border-line px-3 py-1.5 hover:bg-hover" href={`/api/v1/logs/export?${params}&format=json`}><Download className="h-4 w-4" aria-hidden />JSON</a>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <select aria-label="Catégorie" className="h-9 rounded-md border border-line bg-surface px-3 text-sm" value={category} onChange={(e) => { setCategory(e.target.value); setPage(0); }}>
          <option value="">Toutes les catégories</option>
          {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <Input className="max-w-xs" placeholder="Rechercher dans le résumé" aria-label="Recherche" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        <Input className="max-w-xs" placeholder="Identifiant du membre" aria-label="Membre" value={target} onChange={(e) => { setTarget(e.target.value); setPage(0); }} />
      </div>
      <DataTable
        rows={data?.items}
        loading={isLoading}
        rowKey={(r) => r.id}
        page={data ? { index: data.page, pageCount: Math.ceil(data.total / data.pageSize), onChange: setPage } : undefined}
        empty={{ icon: FileClock, title: 'Aucune entrée', description: 'Aucun événement ne correspond à ces critères.' }}
        columns={[
          { key: 'date', header: 'Date', cell: (r) => formatDate(r.createdAt) },
          { key: 'cat', header: 'Catégorie', cell: (r) => <Badge>{CATEGORIES[r.category] ?? r.category}</Badge> },
          { key: 'summary', header: 'Résumé', cell: (r) => r.summary },
          { key: 'target', header: 'Cible', cell: (r) => <span className="font-mono text-xs text-muted">{r.targetId ?? '—'}</span> },
        ]}
      />
    </div>
  );
}
