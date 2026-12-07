'use client';

import { Gavel, UserMinus, UserPlus, Users } from 'lucide-react';
import { StatsCharts } from '@/components/StatsCharts';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import type { Overview } from '@/lib/types';

function Stat({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <div className="flex items-center gap-2 text-xs text-muted">
        <Icon className="h-4 w-4" aria-hidden /> {label}
      </div>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
    </div>
  );
}

export default function OverviewPage() {
  const { me } = useAuth();
  const { data, error, mutate } = useApi<Overview>('/api/v1/overview', { refreshInterval: 60_000 });
  useRealtime(['sanction.created', 'member.joined', 'member.left'], () => void mutate());

  const joins = data?.members.reduce((n, m) => n + m.joins, 0) ?? 0;
  const leaves = data?.members.reduce((n, m) => n + m.leaves, 0) ?? 0;
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold">Vue d’ensemble</h1>
        <p className="mt-1 text-sm text-muted">Connecté en tant que {me.user.globalName ?? me.user.username}.</p>
      </header>
      {error ? (
        <p role="alert" className="text-sm text-danger">Impossible de charger les statistiques.</p>
      ) : !data ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat icon={Users} label="Membres" value={data.guild.memberCount} />
            <Stat icon={Gavel} label="Sanctions actives" value={data.activeSanctions ?? '—'} />
            <Stat icon={UserPlus} label="Arrivées (30 j)" value={joins} />
            <Stat icon={UserMinus} label="Départs (30 j)" value={leaves} />
          </div>
          <StatsCharts overview={data} />
        </>
      )}
    </div>
  );
}
