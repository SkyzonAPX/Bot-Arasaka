'use client';

import { ShieldAlert } from 'lucide-react';
import { DataTable } from '@/components/DataTable';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SANCTION_LABELS, STATUS_LABELS, formatDate } from '@/lib/format';
import type { SanctionRow } from '@/lib/types';

const TONE = { ACTIVE: 'danger', EXPIRED: 'neutral', REVERTED: 'warning', DONE: 'neutral' } as const;

export interface SanctionTableProps {
  rows: SanctionRow[] | undefined;
  loading?: boolean;
  canRevert: boolean;
  onRevert: (row: SanctionRow) => void;
  page?: { index: number; pageCount: number; onChange: (index: number) => void };
}

export function SanctionTable({ rows, loading, canRevert, onRevert, page }: SanctionTableProps) {
  return (
    <DataTable
      rows={rows}
      loading={loading}
      page={page}
      rowKey={(r) => r.id}
      empty={{ icon: ShieldAlert, title: 'Aucune sanction', description: 'Aucune sanction ne correspond à ces critères.' }}
      columns={[
        { key: 'case', header: 'Cas', cell: (r) => <span className="font-mono">#{r.caseNumber}</span> },
        { key: 'type', header: 'Type', cell: (r) => SANCTION_LABELS[r.type] ?? r.type },
        { key: 'target', header: 'Membre', cell: (r) => <span className="font-mono text-xs">{r.targetId}</span> },
        { key: 'reason', header: 'Motif', cell: (r) => r.reason ?? <span className="text-muted">—</span> },
        { key: 'source', header: 'Origine', cell: (r) => r.source },
        { key: 'date', header: 'Date', cell: (r) => formatDate(r.createdAt) },
        { key: 'status', header: 'Statut', cell: (r) => <Badge tone={TONE[r.status as keyof typeof TONE] ?? 'neutral'}>{STATUS_LABELS[r.status] ?? r.status}</Badge> },
        {
          key: 'actions',
          header: '',
          cell: (r) =>
            canRevert && r.status === 'ACTIVE' ? (
              <Button size="sm" variant="ghost" onClick={() => onRevert(r)}>
                Annuler
              </Button>
            ) : null,
        },
      ]}
    />
  );
}
