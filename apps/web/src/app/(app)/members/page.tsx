'use client';

import { Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BulkBar } from '@/components/BulkBar';
import { DataTable } from '@/components/DataTable';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi, useRoleNames } from '@/lib/hooks';
import type { MemberView, Page } from '@/lib/types';

export default function MembersPage() {
  const router = useRouter();
  const { can } = useAuth();
  const roleNames = useRoleNames();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('joined_desc');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);

  const params = new URLSearchParams({ sort, page: String(page), pageSize: '25' });
  if (query.trim()) params.set('query', query.trim());
  if (status) params.set('status', status);
  const { data, isLoading, mutate } = useApi<Page<MemberView>>(`/api/v1/members?${params}`, { keepPreviousData: true });
  const canBulk = can('member.warn') || can('member.kick');

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 25 ? s : [...s, id]));

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Membres</h1>
      <div className="flex flex-wrap gap-3">
        <Input className="max-w-xs" placeholder="Nom ou identifiant" aria-label="Rechercher" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
        <select aria-label="Statut" className="h-9 rounded-md border border-line bg-surface px-3 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}>
          <option value="">Tous</option>
          <option value="present">Présents</option>
          <option value="left">Partis</option>
        </select>
        <select aria-label="Tri" className="h-9 rounded-md border border-line bg-surface px-3 text-sm" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="joined_desc">Arrivée : récents d’abord</option>
          <option value="joined_asc">Arrivée : anciens d’abord</option>
          <option value="name">Nom</option>
        </select>
      </div>
      {canBulk && <BulkBar selected={selected} can={can} onClear={() => setSelected([])} onDone={() => void mutate()} />}
      <DataTable
        rows={data?.items}
        loading={isLoading}
        rowKey={(m) => m.userId}
        onRowClick={(m) => router.push(`/members/${m.userId}`)}
        page={data ? { index: data.page, pageCount: Math.ceil(data.total / data.pageSize), onChange: setPage } : undefined}
        empty={{ icon: Users, title: 'Aucun membre', description: 'Aucun membre ne correspond à la recherche. Les membres apparaissent après la première synchronisation.' }}
        columns={[
          ...(canBulk
            ? [{
                key: 'select',
                header: '',
                className: 'w-10',
                cell: (m: MemberView) => (
                  <input type="checkbox" aria-label={`Sélectionner ${m.username}`} checked={selected.includes(m.userId)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(m.userId)} />
                ),
              }]
            : []),
          { key: 'name', header: 'Membre', cell: (m) => <span className="font-medium">{m.displayName ?? m.username}</span> },
          { key: 'id', header: 'Identifiant', cell: (m) => <span className="font-mono text-xs text-muted">{m.userId}</span> },
          { key: 'roles', header: 'Rôles', cell: (m) => <span className="flex flex-wrap gap-1">{m.roleIds.slice(0, 3).map((r) => <Badge key={r}>{roleNames[r] ?? r}</Badge>)}{m.roleIds.length > 3 && <Badge>+{m.roleIds.length - 3}</Badge>}</span> },
          { key: 'joined', header: 'Arrivée', cell: (m) => formatDate(m.joinedAt) },
          { key: 'status', header: 'Statut', cell: (m) => (m.leftAt ? <Badge tone="warning">Parti</Badge> : <Badge tone="success">Présent</Badge>) },
        ]}
      />
    </div>
  );
}
