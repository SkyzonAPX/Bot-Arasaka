'use client';

import { Lock, ShieldCheck, ShieldHalf, Siren } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';

interface Overview {
  level: 'normal' | 'enhanced' | 'lockdown';
  lockdown: { at: string; by: string; channelCount: number } | null;
  events: { id: string; kind: string; level: string; summary: string; createdAt: string }[];
}
interface SecurityCfg { security: { enabled: boolean; autoActions: { joinBurstAction: string; newAccountAction: string } } }

const LEVEL_LABEL = { normal: 'Normal', enhanced: 'Renforcé', lockdown: 'Verrouillage d’urgence' } as const;
const TONE = { info: 'neutral', warning: 'warning', critical: 'danger' } as const;

export default function SecurityPage() {
  const { can } = useAuth();
  const { data, mutate } = useApi<Overview>('/api/v1/security');
  const { data: cfg, mutate: refreshCfg } = useApi<SecurityCfg>('/api/v1/config');
  const [confirm, setConfirm] = useState<'lockdown' | 'lift' | null>(null);
  useRealtime(['security.alert'], () => void mutate());

  async function run(promise: Promise<unknown>, ok: string) {
    try {
      await promise;
      toast.success(ok);
      await Promise.all([mutate(), refreshCfg()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Action impossible.');
    }
  }

  if (!data) {
    return (
      <div className="space-y-6" aria-busy="true">
        <PageHeader title="Anti-raid et sécurité" />
        <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div>
        <Skeleton className="h-48 rounded-xl" />
      </div>
    );
  }
  const autoOn = cfg && (cfg.security.autoActions.joinBurstAction !== 'none' || cfg.security.autoActions.newAccountAction !== 'none');
  return (
    <div className="space-y-6">
      <PageHeader title="Anti-raid et sécurité" description="Niveau de protection, surveillance des arrivées et verrouillage d’urgence du serveur." />
      {data.lockdown && (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm animate-fade-in">
          <Siren className="h-4 w-4 shrink-0 text-danger" aria-hidden />
          <span>Le serveur est <strong>verrouillé</strong> depuis {formatDate(data.lockdown.at)} ({data.lockdown.channelCount} salons en lecture seule).</span>
        </div>
      )}
      <section className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="flex items-center gap-1.5 text-xs text-muted"><ShieldHalf className="h-3.5 w-3.5" aria-hidden />Niveau de protection</p>
          <p className="mt-1 font-display text-xl font-semibold">{LEVEL_LABEL[data.level]}</p>
          {can('security.write') && data.level !== 'lockdown' && (
            <div className="mt-3 flex gap-2">
              {(['normal', 'enhanced'] as const).map((l) => (
                <Button key={l} size="sm" variant={data.level === l ? 'primary' : 'secondary'} disabled={data.level === l} onClick={() => void run(apiFetch('/api/v1/security/level', { method: 'POST', body: { level: l } }), 'Niveau mis à jour.')}>{LEVEL_LABEL[l]}</Button>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="flex items-center gap-1.5 text-xs text-muted"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />Module</p>
          <p className="mt-1 font-display text-xl font-semibold">{cfg?.security.enabled ? 'Surveillance active' : 'Désactivé'}</p>
          <p className="mt-1 text-xs text-muted">{autoOn ? 'Des actions automatiques sont activées.' : 'Alerte seulement : aucune action automatique.'}</p>
          {can('config.write') && cfg && (
            <div className="mt-3 flex items-center gap-2 text-xs text-muted">
              <Switch label="Activer le module de sécurité" checked={cfg.security.enabled} onChange={(v) => void run(apiFetch('/api/v1/config/security', { method: 'PUT', body: { enabled: v } }), 'Module mis à jour.')} />
              {cfg.security.enabled ? 'Activé' : 'Désactivé'}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="flex items-center gap-1.5 text-xs text-muted"><Lock className="h-3.5 w-3.5" aria-hidden />Verrouillage d’urgence</p>
          <p className="mt-1 font-display text-xl font-semibold">{data.lockdown ? 'Actif' : 'Inactif'}</p>
          <p className="mt-1 text-xs text-muted">{data.lockdown ? `Actif depuis ${formatDate(data.lockdown.at)} (${data.lockdown.channelCount} salons)` : 'Tous les salons sont dans leur état normal.'}</p>
          {can('security.lockdown') && (
            <Button className="mt-3" size="sm" variant={data.lockdown ? 'secondary' : 'danger'} onClick={() => setConfirm(data.lockdown ? 'lift' : 'lockdown')}>{data.lockdown ? 'Lever le verrouillage' : 'Verrouiller le serveur'}</Button>
          )}
        </div>
      </section>

      <section className="space-y-2" aria-label="Événements de sécurité">
        <h2 className="font-display text-[15px] font-medium">Événements de sécurité</h2>
        <DataTable
          rows={data.events}
          rowKey={(e) => e.id}
          empty={{ icon: ShieldCheck, title: 'Aucun événement', description: 'Aucune activité suspecte détectée.' }}
          columns={[
            { key: 'date', header: 'Date', cell: (e) => <span className="whitespace-nowrap text-muted">{formatDate(e.createdAt)}</span> },
            { key: 'kind', header: 'Type', cell: (e) => <Badge tone={TONE[e.level as keyof typeof TONE] ?? 'neutral'}>{e.kind}</Badge> },
            { key: 'summary', header: 'Détail', cell: (e) => e.summary },
          ]}
        />
      </section>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === 'lockdown' ? 'Verrouiller le serveur' : 'Lever le verrouillage'}
        description={confirm === 'lockdown' ? 'Les salons textuels non exemptés deviennent en lecture seule pour tous. L’état précédent de chaque salon est mémorisé et restauré à la levée.' : 'L’état précédent de chaque salon sera restauré.'}
        confirmLabel={confirm === 'lockdown' ? 'Verrouiller' : 'Lever'}
        destructive={confirm === 'lockdown'}
        requireText={confirm === 'lockdown' ? 'VERROUILLER' : undefined}
        onConfirm={async () => {
          await apiFetch(confirm === 'lockdown' ? '/api/v1/security/lockdown' : '/api/v1/security/lockdown/lift', { method: 'POST', body: {} });
          toast.success(confirm === 'lockdown' ? 'Serveur verrouillé.' : 'Verrouillage levé.');
          await mutate();
        }}
      />
    </div>
  );
}
