'use client';

import { Ban, Copy, ExternalLink, ShieldAlert, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { DataTable, type RowAction } from '@/components/DataTable';
import { UserChip } from '@/components/UserChip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SOURCE_LABELS } from '@/lib/auditLabels';
import { SANCTION_LABELS, STATUS_LABELS, formatDate } from '@/lib/format';
import { useIdentities } from '@/lib/identities';
import type { SanctionRow } from '@/lib/types';

const TONE = { ACTIVE: 'danger', EXPIRED: 'neutral', REVERTED: 'warning', DONE: 'neutral' } as const;

export interface SanctionTableProps {
  rows: SanctionRow[] | undefined;
  loading?: boolean;
  canRevert: boolean;
  onRevert: (row: SanctionRow) => void;
  page?: { index: number; pageCount: number; onChange: (index: number) => void };
  /** Masque la colonne « Membre » (fiche d'un membre). */
  hideTarget?: boolean;
  summary?: string;
}

export function SanctionTable({ rows, loading, canRevert, onRevert, page, hideTarget, summary }: SanctionTableProps) {
  const router = useRouter();
  const identities = useIdentities(rows?.flatMap((r) => [r.targetId, r.moderatorId]) ?? []);

  function actions(r: SanctionRow): RowAction[] {
    const list: RowAction[] = [];
    if (!hideTarget) list.push({ label: 'Ouvrir la fiche du membre', icon: ExternalLink, onSelect: () => router.push(`/members/${r.targetId}`) });
    list.push({ label: 'Copier l’identifiant du membre', icon: Copy, onSelect: () => void navigator.clipboard.writeText(r.targetId).then(() => toast.success('Identifiant copié.')) });
    if (canRevert && r.status === 'ACTIVE') list.push({ label: 'Annuler la sanction', icon: Undo2, danger: true, onSelect: () => onRevert(r) });
    return list;
  }

  return (
    <DataTable
      rows={rows}
      loading={loading}
      page={page}
      storageKey="sanctions"
      summary={summary}
      rowKey={(r) => r.id}
      rowActions={actions}
      empty={{ icon: ShieldAlert, title: 'Aucune sanction', description: 'Aucune sanction ne correspond à ces critères.' }}
      columns={[
        { key: 'case', header: 'Cas', cell: (r) => <span className="font-mono text-muted">#{r.caseNumber}</span> },
        { key: 'type', header: 'Type', cell: (r) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Ban className="h-3.5 w-3.5 text-faint" aria-hidden />{SANCTION_LABELS[r.type] ?? r.type}</span> },
        ...(hideTarget ? [] : [{ key: 'target', header: 'Membre', cell: (r: SanctionRow) => <UserChip id={r.targetId} identity={identities[r.targetId]} link /> }]),
        { key: 'reason', header: 'Motif', className: 'max-w-xs', cell: (r) => <span className="line-clamp-2">{r.reason ?? <span className="text-faint">Aucun motif</span>}</span> },
        { key: 'moderator', header: 'Modérateur', defaultHidden: true, cell: (r) => <UserChip id={r.moderatorId} identity={identities[r.moderatorId]} /> },
        { key: 'source', header: 'Origine', cell: (r) => <span className="text-muted">{SOURCE_LABELS[r.source] ?? r.source}</span> },
        { key: 'date', header: 'Date', cell: (r) => <span className="whitespace-nowrap text-muted">{formatDate(r.createdAt)}</span> },
        { key: 'expires', header: 'Expire', defaultHidden: true, cell: (r) => <span className="whitespace-nowrap text-muted">{r.expiresAt ? formatDate(r.expiresAt) : '—'}</span> },
        { key: 'status', header: 'Statut', cell: (r) => <Badge tone={TONE[r.status as keyof typeof TONE] ?? 'neutral'}>{STATUS_LABELS[r.status] ?? r.status}</Badge> },
        { key: 'revert', header: '', cell: (r) => (canRevert && r.status === 'ACTIVE' ? <Button size="sm" variant="ghost" onClick={() => onRevert(r)}>Annuler</Button> : null) },
      ]}
    />
  );
}
