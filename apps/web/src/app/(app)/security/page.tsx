'use client';

import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/DataTable';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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

  if (!data) return null;
  const autoOn = cfg && (cfg.security.autoActions.joinBurstAction !== 'none' || cfg.security.autoActions.newAccountAction !== 'none');
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-semibold tracking-tight">Anti-raid et sécurité</h1>
      <section className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs text-muted">Niveau de protection</p>
          <p className="mt-1 text-lg font-semibold">{LEVEL_LABEL[data.level]}</p>
          {can('security.write') && data.level !== 'lockdown' && (
            <div className="mt-3 flex gap-2">
              {(['normal', 'enhanced'] as const).map((l) => (
                <Button key={l} size="sm" variant={data.level === l ? 'primary' : 'secondary'} disabled={data.level === l} onClick={() => void run(apiFetch('/api/v1/security/level', { method: 'POST', body: { level: l } }), 'Niveau mis à jour.')}>{LEVEL_LABEL[l]}</Button>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs text-muted">Module</p>
          <p className="mt-1 text-lg font-semibold">{cfg?.security.enabled ? 'Surveillance active' : 'Désactivé'}</p>
          <p className="mt-1 text-xs text-muted">{autoOn ? 'Des actions automatiques sont activées.' : 'Alerte seulement : aucune action automatique.'}</p>
          {can('config.write') && cfg && (
            <Button className="mt-3" size="sm" onClick={() => void run(apiFetch('/api/v1/config/security', { method: 'PUT', body: { enabled: !cfg.security.enabled } }), 'Module mis à jour.')}>{cfg.security.enabled ? 'Désactiver' : 'Activer'}</Button>
          )}
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs text-muted">Verrouillage d’urgence</p>
          <p className="mt-1 text-sm">{data.lockdown ? `Actif depuis ${formatDate(data.lockdown.at)} (${data.lockdown.channelCount} salons)` : 'Inactif'}</p>
          {can('security.lockdown') && (
            <Button className="mt-3" size="sm" variant={data.lockdown ? 'secondary' : 'danger'} onClick={() => setConfirm(data.lockdown ? 'lift' : 'lockdown')}>{data.lockdown ? 'Lever le verrouillage' : 'Verrouiller le serveur'}</Button>
          )}
        </div>
      </section>

      <section className="space-y-2" aria-label="Événements de sécurité">
        <h2 className="text-sm font-medium">Événements de sécurité</h2>
        <DataTable
          rows={data.events}
          rowKey={(e) => e.id}
          empty={{ icon: ShieldCheck, title: 'Aucun événement', description: 'Aucune activité suspecte détectée.' }}
          columns={[
            { key: 'date', header: 'Date', cell: (e) => formatDate(e.createdAt) },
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
