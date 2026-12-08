'use client';

import { AlertTriangle, UserCog } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';

interface Role { id: string; name: string; color: number; position: number; managed: boolean; dangerous: string[]; memberCount: number }

export default function RolesPage() {
  const { data, isLoading, mutate } = useApi<{ roles: Role[] }>('/api/v1/roles');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      await apiFetch('/api/v1/roles', { method: 'POST', body: { name } });
      toast.success('Rôle créé.');
      setName('');
      await mutate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Création impossible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Gestion des rôles" description="Rôles du serveur Discord, triés par position. Les permissions sensibles sont signalées." />
      <div className="flex max-w-md gap-2">
        <Input placeholder="Nom du nouveau rôle" aria-label="Nom du rôle" value={name} onChange={(e) => setName(e.target.value)} />
        <Button variant="primary" disabled={busy || !name.trim()} onClick={() => void create()}>Créer</Button>
      </div>
      <DataTable
        rows={data?.roles}
        storageKey="roles"
        summary={data ? `${data.roles.length} rôle${data.roles.length > 1 ? 's' : ''}` : undefined}
        loading={isLoading}
        rowKey={(r) => r.id}
        empty={{ icon: UserCog, title: 'Aucun rôle' }}
        columns={[
          { key: 'name', header: 'Rôle', cell: (r) => <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full border border-line" style={{ background: r.color ? `#${r.color.toString(16).padStart(6, '0')}` : 'transparent' }} aria-hidden />{r.name}</span> },
          { key: 'pos', header: 'Position', className: 'tabular-nums', cell: (r) => r.position },
          { key: 'members', header: 'Membres', className: 'tabular-nums', cell: (r) => r.memberCount },
          { key: 'managed', header: 'Origine', cell: (r) => (r.managed ? <Badge>Intégration</Badge> : 'Manuel') },
          { key: 'danger', header: 'Permissions sensibles', cell: (r) => r.dangerous.length ? <span className="flex flex-wrap items-center gap-1 text-warning"><AlertTriangle className="h-4 w-4" aria-hidden />{r.dangerous.join(', ')}</span> : <span className="text-faint">Aucune</span> },
        ]}
      />
    </div>
  );
}
