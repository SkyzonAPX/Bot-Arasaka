'use client';

import { Hash, Lock, LockOpen, Timer, TimerOff } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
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
      <PageHeader title="Salons" description="Verrouillez un salon ou réglez son mode lent. Ces actions s’appliquent tout de suite sur Discord." />
      <DataTable
        rows={data?.channels.filter((c) => c.type === 'text')}
        loading={isLoading}
        rowKey={(c) => c.id}
        empty={{ icon: Hash, title: 'Aucun salon textuel' }}
        columns={[
          { key: 'name', header: 'Salon', cell: (c) => <span className="inline-flex items-center gap-1.5"><Hash className="h-3.5 w-3.5 text-faint" aria-hidden />{c.name}</span> },
          {
            key: 'actions',
            header: 'Actions',
            cell: (c) => (
              <span className="flex flex-wrap gap-1.5">
                <Button size="sm" onClick={() => void act(c.id, 'lock')}><Lock className="h-3.5 w-3.5" aria-hidden />Verrouiller</Button>
                <Button size="sm" onClick={() => void act(c.id, 'unlock')}><LockOpen className="h-3.5 w-3.5" aria-hidden />Déverrouiller</Button>
                <Button size="sm" onClick={() => void act(c.id, 'slowmode', { seconds: 10 })}><Timer className="h-3.5 w-3.5" aria-hidden />Mode lent 10 s</Button>
                <Button size="sm" variant="ghost" onClick={() => void act(c.id, 'slowmode', { seconds: 0 })}><TimerOff className="h-3.5 w-3.5" aria-hidden />Mode lent off</Button>
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}
