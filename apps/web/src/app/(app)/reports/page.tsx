'use client';

import { Flag } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { UserChip } from '@/components/UserChip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useIdentities } from '@/lib/identities';
import { useRealtime } from '@/lib/realtime';
import { cn } from '@/lib/utils';

interface ReportRow {
  id: string; guildId: string; number: number; reporterId: string; targetId: string; channelId: string | null; messageId: string | null;
  reason: string; status: 'open' | 'handled' | 'dismissed'; handledBy: string | null; handledAt: string | null; resolution: string | null; createdAt: string;
}

const STATUSES: [string, string][] = [['open', 'À examiner'], ['handled', 'Traités'], ['dismissed', 'Classés'], ['', 'Tous']];
const STATUS_BADGE = { open: <Badge tone="warning">À examiner</Badge>, handled: <Badge tone="success">Traité</Badge>, dismissed: <Badge>Classé</Badge> } as const;

export default function ReportsPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState('open');
  const { data, mutate, isLoading, error } = useApi<ReportRow[]>(`/api/v1/reports${status ? `?status=${status}` : ''}`);
  useRealtime(['report.updated'], () => void mutate());
  const identities = useIdentities(data?.flatMap((r) => [r.reporterId, r.targetId, r.handledBy]) ?? []);

  const resolve = async (r: ReportRow, to: 'handled' | 'dismissed') => {
    try {
      await apiFetch(`/api/v1/reports/${r.id}/resolve`, { method: 'POST', body: { status: to } });
      toast.success(to === 'handled' ? 'Signalement marqué comme traité.' : 'Signalement classé.');
      await mutate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action impossible.');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Signalements"
        description="Signalements faits par les membres via le menu contextuel Discord (« Signaler ce message » ou « Signaler ce membre »). Aucun contenu de message n’est conservé : seuls des identifiants et le motif."
        actions={
          <div role="group" aria-label="Statut" className="flex rounded-md border border-line p-0.5">
            {STATUSES.map(([v, label]) => (
              <button key={v} type="button" aria-pressed={status === v} onClick={() => setStatus(v)} className={cn('rounded px-2.5 py-1 text-xs transition-colors', status === v ? 'bg-hover text-fg' : 'text-muted hover:text-fg')}>{label}</button>
            ))}
          </div>
        }
      />
      {error && <p role="alert" className="text-sm text-danger">{error.message}</p>}
      <DataTable
        rows={data}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty={{ icon: Flag, title: 'Aucun signalement', description: 'Aucun signalement ne correspond à ce filtre.' }}
        columns={[
          { key: 'n', header: 'N°', className: 'tabular-nums', cell: (r) => `#${r.number}` },
          { key: 'target', header: 'Signalé', cell: (r) => <UserChip id={r.targetId} identity={identities[r.targetId]} link /> },
          { key: 'reason', header: 'Motif', cell: (r) => (
            <span className="block max-w-md">
              <span className="block break-words">{r.reason}</span>
              {r.messageId && r.channelId && <a className="text-xs text-accent hover:underline" href={`https://discord.com/channels/${r.guildId}/${r.channelId}/${r.messageId}`} target="_blank" rel="noreferrer noopener">Voir le message sur Discord</a>}
              {r.resolution && <span className="block text-xs text-muted">Décision : {r.resolution}</span>}
            </span>
          ) },
          { key: 'reporter', header: 'Par', cell: (r) => <UserChip id={r.reporterId} identity={identities[r.reporterId]} link /> },
          { key: 'date', header: 'Date', cell: (r) => <span className="text-muted">{formatDate(r.createdAt)}</span> },
          { key: 'status', header: 'Statut', cell: (r) => STATUS_BADGE[r.status] },
          { key: 'actions', header: '', cell: (r) => r.status === 'open' && can('member.warn') ? (
            <span className="flex justify-end gap-2">
              <Button size="sm" onClick={() => void resolve(r, 'handled')}>Traité</Button>
              <Button size="sm" variant="ghost" onClick={() => void resolve(r, 'dismissed')}>Classer</Button>
            </span>
          ) : null },
        ]}
      />
    </div>
  );
}
