'use client';

import { Hash } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable } from '@/components/DataTable';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';

interface Channel { id: string; name: string; type: string }

export default function ChannelsPage() {
  const { data, isLoading } = useApi<{ channels: Channel[] }>('/api/v1/channels');

  async function act(id: string, action: 'lock' | 'unlock' | 'slowmode', body: object = {}) {
    try {
      await apiFetch(`/api/v1/channels/${id}/${action}`, { method: 'POST', body });
      toast.success('Action effectuée.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Action impossible.');
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-semibold tracking-tight">Salons</h1>
      <DataTable
        rows={data?.channels.filter((c) => c.type === 'text')}
        loading={isLoading}
        rowKey={(c) => c.id}
        empty={{ icon: Hash, title: 'Aucun salon textuel' }}
        columns={[
          { key: 'name', header: 'Salon', cell: (c) => `#${c.name}` },
          {
            key: 'actions',
            header: 'Actions',
            cell: (c) => (
              <span className="flex gap-2">
                <Button size="sm" onClick={() => void act(c.id, 'lock')}>Verrouiller</Button>
                <Button size="sm" onClick={() => void act(c.id, 'unlock')}>Déverrouiller</Button>
                <Button size="sm" onClick={() => void act(c.id, 'slowmode', { seconds: 10 })}>Mode lent 10 s</Button>
                <Button size="sm" variant="ghost" onClick={() => void act(c.id, 'slowmode', { seconds: 0 })}>Mode lent off</Button>
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}
