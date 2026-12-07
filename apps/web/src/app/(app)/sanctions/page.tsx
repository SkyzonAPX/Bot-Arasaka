'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { SanctionTable } from '@/components/SanctionTable';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { SANCTION_LABELS, STATUS_LABELS } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import type { Page, SanctionRow } from '@/lib/types';

export default function SanctionsPage() {
  const { can } = useAuth();
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [target, setTarget] = useState('');
  const [page, setPage] = useState(0);
  const [revert, setRevert] = useState<SanctionRow | null>(null);

  const params = new URLSearchParams({ page: String(page), pageSize: '25' });
  if (type) params.set('type', type);
  if (status) params.set('status', status);
  if (target.trim()) params.set('target', target.trim());
  const { data, isLoading, mutate } = useApi<Page<SanctionRow>>(`/api/v1/sanctions?${params}`, { keepPreviousData: true });
  useRealtime(['sanction.created', 'sanction.reverted'], () => void mutate());

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Sanctions</h1>
      <div className="flex flex-wrap gap-3">
        <Input className="max-w-xs" placeholder="Membre (nom ou identifiant)" aria-label="Membre" value={target} onChange={(e) => { setTarget(e.target.value); setPage(0); }} />
        <select aria-label="Type" className="h-9 rounded-md border border-line bg-surface px-3 text-sm" value={type} onChange={(e) => { setType(e.target.value); setPage(0); }}>
          <option value="">Tous les types</option>
          {Object.entries(SANCTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select aria-label="Statut" className="h-9 rounded-md border border-line bg-surface px-3 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }}>
          <option value="">Tous les statuts</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <SanctionTable
        rows={data?.items}
        loading={isLoading}
        canRevert={can('sanction.revert')}
        onRevert={setRevert}
        page={data ? { index: data.page, pageCount: Math.ceil(data.total / data.pageSize), onChange: setPage } : undefined}
      />
      <ConfirmDialog
        open={revert !== null}
        onOpenChange={(o) => !o && setRevert(null)}
        title={`Annuler le cas n°${revert?.caseNumber ?? ''}`}
        description="La sanction sera levée sur Discord lorsque c’est possible et marquée comme annulée."
        confirmLabel="Annuler la sanction"
        onConfirm={async () => {
          if (!revert) return;
          await apiFetch(`/api/v1/sanctions/${revert.id}/revert`, { method: 'POST', body: {} });
          toast.success('Sanction annulée.');
          await mutate();
        }}
      />
    </div>
  );
}
