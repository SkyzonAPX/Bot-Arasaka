'use client';

import { LifeBuoy } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { UserChip } from '@/components/UserChip';
import { Switch } from '@/components/ui/switch';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi, useRoleNames } from '@/lib/hooks';
import { useIdentities } from '@/lib/identities';
import { useRealtime } from '@/lib/realtime';

interface Row { id: string; number: number; status: 'open' | 'closed'; categoryName: string; openerId: string; assigneeId: string | null; subject: string | null; createdAt: string; rating: number | null }
interface Category { id: string; name: string; staffRoleIds: string[]; maxOpenPerUser: number; enabled: boolean }
interface Channel { id: string; name: string; type: string }
interface Cfg { tickets: { enabled: boolean; panelChannelId?: string | null } }

export default function TicketsPage() {
  const { can } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState<'' | 'open' | 'closed'>('open');
  const { data, mutate, isLoading } = useApi<{ items: Row[]; total: number }>(`/api/v1/tickets?pageSize=50${status ? `&status=${status}` : ''}`);
  const { data: cats, mutate: refreshCats } = useApi<{ categories: Category[] }>('/api/v1/ticket-categories');
  const { data: cfg, mutate: refreshCfg } = useApi<Cfg>('/api/v1/config');
  const { data: chans } = useApi<{ channels: Channel[] }>(can('ticket.manage') ? '/api/v1/channels' : null);
  const roleNames = useRoleNames();
  const [name, setName] = useState('');
  const [staffRole, setStaffRole] = useState('');
  const [panelChannel, setPanelChannel] = useState('');
  const [toDelete, setToDelete] = useState<Category | null>(null);
  const identities = useIdentities(data?.items.flatMap((t) => [t.openerId, t.assigneeId]) ?? []);
  useRealtime(['ticket.updated'], () => void mutate());

  async function run(p: Promise<unknown>, ok: string) {
    try {
      await p;
      toast.success(ok);
      await Promise.all([mutate(), refreshCats(), refreshCfg()]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action impossible.');
    }
  }

  const manage = can('ticket.manage');
  return (
    <div className="space-y-6">
      <PageHeader
        title="Tickets et support"
        description="Demandes d’aide ouvertes par les membres, catégories et panneau d’ouverture."
        actions={manage && cfg && (
          <span className="flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 text-xs">
            Module {cfg.tickets.enabled ? 'activé' : 'désactivé'}
            <Switch label="Activer le module de tickets" checked={cfg.tickets.enabled} onChange={(v) => void run(apiFetch('/api/v1/config/tickets', { method: 'PUT', body: { enabled: v } }), 'Module mis à jour.')} />
          </span>
        )}
      />

      <section className="space-y-2" aria-label="Tickets">
        <Segmented label="Statut" value={status} onChange={(v) => setStatus(v as '' | 'open' | 'closed')} options={[['open', 'Ouverts'], ['closed', 'Fermés'], ['', 'Tous']]} />
        <DataTable
          rows={data?.items}
          loading={isLoading}
          rowKey={(t) => t.id}
          storageKey="tickets"
          summary={data ? `${data.total} ticket${data.total > 1 ? 's' : ''}` : undefined}
          onRowClick={(t) => router.push(`/tickets/${t.id}`)}
          empty={{ icon: LifeBuoy, title: 'Aucun ticket', description: 'Aucun ticket ne correspond à ce filtre.' }}
          columns={[
            { key: 'n', header: 'N°', cell: (t) => <Link className="font-mono text-accent hover:underline" href={`/tickets/${t.id}`}>#{t.number}</Link> },
            { key: 'cat', header: 'Catégorie', cell: (t) => t.categoryName },
            { key: 'sub', header: 'Sujet', cell: (t) => t.subject ?? '—' },
            { key: 'op', header: 'Auteur', cell: (t) => <UserChip id={t.openerId} identity={identities[t.openerId]} link /> },
            { key: 'as', header: 'Responsable', defaultHidden: true, cell: (t) => (t.assigneeId ? <UserChip id={t.assigneeId} identity={identities[t.assigneeId]} /> : <span className="text-faint">Non assigné</span>) },
            { key: 'st', header: 'État', cell: (t) => <Badge tone={t.status === 'open' ? 'success' : 'neutral'}>{t.status === 'open' ? 'Ouvert' : 'Fermé'}</Badge> },
            { key: 'rt', header: 'Note', cell: (t) => (t.rating ? `${t.rating}/5` : '—') },
            { key: 'd', header: 'Ouvert le', cell: (t) => <span className="whitespace-nowrap text-muted">{formatDate(t.createdAt)}</span> },
          ]}
        />
      </section>

      {manage && (
        <Panel title="Catégories" bodyClassName="space-y-4">
          <DataTable
            rows={cats?.categories}
            rowKey={(c) => c.id}
            empty={{ icon: LifeBuoy, title: 'Aucune catégorie', description: 'Créez une catégorie pour pouvoir publier le panneau.' }}
            columns={[
              { key: 'n', header: 'Nom', cell: (c) => c.name },
              { key: 'r', header: 'Rôles staff', cell: (c) => (c.staffRoleIds.length ? c.staffRoleIds.map((r) => roleNames[r] ?? r).join(', ') : 'Tout le staff') },
              { key: 'm', header: 'Max / membre', cell: (c) => c.maxOpenPerUser },
              { key: 'e', header: 'Active', cell: (c) => (
                <Switch label={`Catégorie ${c.name} active`} checked={c.enabled} onChange={() => void run(apiFetch(`/api/v1/ticket-categories/${c.id}`, { method: 'PATCH', body: { enabled: !c.enabled } }), 'Catégorie mise à jour.')} />
              ) },
              { key: 'x', header: '', cell: (c) => <Button size="sm" variant="danger" onClick={() => setToDelete(c)}>Supprimer</Button> },
            ]}
          />
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(apiFetch('/api/v1/ticket-categories', { method: 'POST', body: { name, staffRoleIds: staffRole ? [staffRole] : [] } }), 'Catégorie créée.').then(() => setName(''));
            }}
          >
            <label className="text-xs text-muted">Nom<Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
            <label className="text-xs text-muted">Rôle staff
              <Select className="mt-1 block" value={staffRole} onChange={(e) => setStaffRole(e.target.value)}>
                <option value="">Tout le staff</option>
                {Object.entries(roleNames).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
              </Select>
            </label>
            <Button type="submit" size="sm">Ajouter</Button>
          </form>

          <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
            <label className="text-xs text-muted">Salon du panneau
              <Select className="mt-1 block" value={panelChannel} onChange={(e) => setPanelChannel(e.target.value)}>
                <option value="">Choisir…</option>
                {chans?.channels.filter((c) => c.type === 'text').map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
              </Select>
            </label>
            <Button size="sm" disabled={!panelChannel} onClick={() => void run(apiFetch('/api/v1/tickets/panel', { method: 'POST', body: { channelId: panelChannel } }), 'Panneau publié.')}>Publier le panneau</Button>
          </div>
        </Panel>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Supprimer la catégorie"
        description={`La catégorie « ${toDelete?.name ?? ''} » sera supprimée. Impossible si elle contient des tickets (désactivez-la alors).`}
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          await apiFetch(`/api/v1/ticket-categories/${toDelete?.id ?? ''}`, { method: 'DELETE' });
          toast.success('Catégorie supprimée.');
          await refreshCats();
        }}
      />
    </div>
  );
}
