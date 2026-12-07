'use client';

import { FolderOpen } from 'lucide-react';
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
import { cn } from '@/lib/utils';

interface CaseRow { id: string; targetId: string; title: string | null; status: 'open' | 'closed'; openedBy: string; assigneeId: string | null; createdAt: string; closedAt: string | null; sanctionCount: number }

const STATUSES: [string, string][] = [['open', 'Ouverts'], ['closed', 'Fermés'], ['', 'Tous']];
const ASSIGNEES: [string, string][] = [['', 'Tous'], ['me', 'Mes dossiers'], ['none', 'Sans responsable']];

function Segment({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md border border-line p-0.5">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cn('rounded px-2.5 py-1 text-xs transition-colors', value === v ? 'bg-hover text-fg' : 'text-muted hover:text-fg')}>{text}</button>
      ))}
    </div>
  );
}

export default function CasesPage() {
  const { me, can } = useAuth();
  const [status, setStatus] = useState('open');
  const [assignee, setAssignee] = useState('');
  const q = new URLSearchParams();
  if (status) q.set('status', status);
  if (assignee) q.set('assignee', assignee);
  const { data, mutate, isLoading, error } = useApi<CaseRow[]>(`/api/v1/cases?${q}`);
  const identities = useIdentities(data?.flatMap((c) => [c.targetId, c.assigneeId]) ?? []);

  async function run(p: Promise<unknown>, ok: string) {
    try {
      await p;
      toast.success(ok);
      await mutate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action impossible.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dossiers"
        description="Suivi des dossiers de modération : qui s’en occupe, depuis quand, combien de sanctions. Un dossier se crée depuis la fiche d’un membre."
        actions={<><Segment label="Statut" value={status} onChange={setStatus} options={STATUSES} /><Segment label="Responsable" value={assignee} onChange={setAssignee} options={ASSIGNEES} /></>}
      />
      {error && <p role="alert" className="text-sm text-danger">{error.message}</p>}
      <DataTable
        rows={data}
        loading={isLoading}
        rowKey={(c) => c.id}
        empty={{ icon: FolderOpen, title: 'Aucun dossier', description: 'Aucun dossier ne correspond à ces filtres.' }}
        columns={[
          { key: 'target', header: 'Membre', cell: (c) => <UserChip id={c.targetId} identity={identities[c.targetId]} link /> },
          { key: 'title', header: 'Dossier', cell: (c) => <span>{c.title ?? <span className="text-muted">Sans titre</span>}</span> },
          { key: 'n', header: 'Sanctions', className: 'tabular-nums', cell: (c) => c.sanctionCount },
          { key: 'assignee', header: 'Responsable', cell: (c) => (c.assigneeId ? <UserChip id={c.assigneeId} identity={identities[c.assigneeId]} /> : <Badge tone="warning">Non assigné</Badge>) },
          { key: 'status', header: 'Statut', cell: (c) => (c.status === 'open' ? <Badge tone="info">Ouvert</Badge> : <Badge>Fermé</Badge>) },
          { key: 'date', header: 'Ouvert le', cell: (c) => <span className="text-muted">{formatDate(c.createdAt)}</span> },
          { key: 'actions', header: '', cell: (c) => (
            <span className="flex justify-end gap-2">
              {c.status === 'open' && can('sanction.revert') && c.assigneeId !== me.user.id && (
                <Button size="sm" onClick={() => void run(apiFetch(`/api/v1/cases/${c.id}/assignee`, { method: 'PUT', body: { moderatorId: me.user.id } }), 'Dossier assigné.')}>Me l’assigner</Button>
              )}
              {c.status === 'open' && can('member.warn') && (
                <Button size="sm" onClick={() => void run(apiFetch(`/api/v1/cases/${c.id}/close`, { method: 'POST', body: {} }), 'Dossier fermé.')}>Fermer</Button>
              )}
            </span>
          ) },
        ]}
      />
    </div>
  );
}
