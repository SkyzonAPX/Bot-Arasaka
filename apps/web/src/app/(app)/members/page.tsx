'use client';

import { Download, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import useSWRInfinite from 'swr/infinite';
import { BulkBar } from '@/components/BulkBar';
import { DataTable } from '@/components/DataTable';
import { SavedViews } from '@/components/SavedViews';
import { EMPTY_FILTER, filterToParams, MemberSearchBar, type MemberFilterState } from '@/components/MemberSearchBar';
import { PageHeader } from '@/components/PageHeader';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi, useRoleNames } from '@/lib/hooks';
import type { CursorPage, MemberRow } from '@/lib/types';

export default function MembersPage() {
  const router = useRouter();
  const { can } = useAuth();
  const roleNames = useRoleNames();
  const { data: rolesData } = useApi<{ roles: { id: string; name: string }[] }>('/api/v1/discord/roles', { revalidateOnFocus: false });
  const [filter, setFilter] = useState<MemberFilterState>(EMPTY_FILTER);
  const [selected, setSelected] = useState<string[]>([]);
  const params = filterToParams(filter);

  const { data, setSize, size, isLoading, isValidating, mutate } = useSWRInfinite<CursorPage<MemberRow>>(
    (_i, prev: CursorPage<MemberRow> | null) => {
      if (prev && !prev.nextCursor) return null;
      const p = new URLSearchParams(params);
      p.set('limit', '25');
      if (prev?.nextCursor) p.set('cursor', prev.nextCursor);
      return `/api/v1/members?${p}`;
    },
    (url: string) => apiFetch<CursorPage<MemberRow>>(url),
    { keepPreviousData: true },
  );
  const rows = data?.flatMap((p) => p.items);
  const more = data?.at(-1)?.nextCursor;
  const canBulk = can('member.warn') || can('member.kick') || can('member.tags') || can('member.note');
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 25 ? s : [...s, id]));

  const exportCsv = async () => {
    const res = await fetch(`/api/v1/members/export?${params}`, { credentials: 'include' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = 'membres.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Membres"
        description="Recherchez, filtrez et ouvrez la fiche d’un membre. Cliquez sur une ligne pour ouvrir son dossier."
        actions={<><SavedViews scope="members" current={filter} onApply={(f) => { setFilter(f); setSelected([]); }} />{can('activity.export') && <Button onClick={() => void exportCsv()}><Download className="h-4 w-4" aria-hidden />Exporter (CSV)</Button>}</>}
      />
      <MemberSearchBar value={filter} onChange={(f) => { setFilter(f); setSelected([]); }} roles={rolesData?.roles ?? []} can={can} />
      {canBulk && <BulkBar selected={selected} can={can} onClear={() => setSelected([])} onDone={() => void mutate()} />}
      <DataTable
        rows={rows}
        loading={isLoading}
        rowKey={(m) => m.userId}
        onRowClick={(m) => router.push(`/members/${m.userId}`)}
        empty={{ icon: Users, title: 'Aucun membre', description: 'Aucun membre ne correspond à la recherche. Les membres apparaissent après la première synchronisation.' }}
        columns={[
          ...(canBulk
            ? [{ key: 'select', header: '', className: 'w-10', cell: (m: MemberRow) => <input type="checkbox" aria-label={`Sélectionner ${m.username}`} checked={selected.includes(m.userId)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(m.userId)} /> }]
            : []),
          { key: 'name', header: 'Membre', cell: (m) => (
            <span className="flex items-center gap-3">
              <Avatar src={m.avatar} name={m.displayName ?? m.username} size="md" />
              <span className="min-w-0 leading-tight">
                <span className="flex items-center gap-2"><span className="truncate font-medium">{m.displayName ?? m.username}</span>{m.leftAt && <Badge tone="warning">Parti</Badge>}</span>
                {m.displayName && <span className="block truncate text-xs text-faint">@{m.username}</span>}
              </span>
            </span>
          ) },
          { key: 'id', header: 'Identifiant', cell: (m) => <span className="font-mono text-xs text-muted">{m.userId}</span> },
          { key: 'roles', header: 'Rôles', cell: (m) => <span className="flex flex-wrap gap-1">{m.roleIds.slice(0, 3).map((r) => <Badge key={r}>{roleNames[r] ?? r}</Badge>)}{m.roleIds.length > 3 && <Badge>+{m.roleIds.length - 3}</Badge>}</span> },
          { key: 'joined', header: 'Ancienneté', cell: (m) => <span className="whitespace-nowrap text-muted tabular">{formatDate(m.joinedAt)}</span> },
          ...(can('sanction.view') ? [{ key: 'sanctions', header: 'Sanctions', cell: (m: MemberRow) => (m.sanctionCount > 0 ? <Badge tone="danger">{m.sanctionCount}</Badge> : <span className="text-muted">0</span>) }] : []),
          ...(can('activity.read') ? [{ key: 'activity', header: 'Dernière activité', cell: (m: MemberRow) => (m.lastActivityAt ? <span className="whitespace-nowrap tabular">{formatDate(m.lastActivityAt)}</span> : <span className="text-faint">Aucune observée</span>) }] : []),
          ...(can('member.tags') ? [{ key: 'tags', header: 'Étiquettes', cell: (m: MemberRow) => <span className="flex flex-wrap gap-1">{(m.tags ?? []).slice(0, 3).map((t) => <Badge key={t} tone="accent">{t}</Badge>)}</span> }] : []),
          { key: 'open', header: '', className: 'w-16', cell: (m) => <Link className="text-[#f0707f] hover:underline" href={`/members/${m.userId}`} onClick={(e) => e.stopPropagation()}>Fiche</Link> },
        ]}
      />
      {rows && rows.length > 0 && (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{rows.length} membre{rows.length > 1 ? 's' : ''} affiché{rows.length > 1 ? 's' : ''}{more ? ' · d’autres résultats disponibles' : ''}</span>
          {more && <Button variant="secondary" disabled={isValidating} onClick={() => void setSize(size + 1)}>{isValidating ? 'Chargement…' : 'Charger plus'}</Button>}
        </div>
      )}
    </div>
  );
}
