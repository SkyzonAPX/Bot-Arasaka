'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/PageHeader';
import { ToggleRow } from '@/components/Form';
import { Panel } from '@/components/Panel';
import { Skeleton } from '@/components/ui/skeleton';
import { AppearanceSettings } from '@/components/AppearanceSettings';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import type { AppearanceConfig } from '@/lib/appearance';

export default function SettingsPage() {
  const { data, mutate } = useApi<{ bot: { enablePresence: boolean }; appearance: AppearanceConfig }>('/api/v1/config');
  const { can } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!data) return <div aria-busy="true" className="space-y-6"><PageHeader title="Paramètres du bot" /><Skeleton className="h-32 max-w-xl rounded-xl" /></div>;

  async function toggle(enabled: boolean) {
    setBusy(true);
    try {
      await apiFetch('/api/v1/config/bot', { method: 'PUT', body: { enablePresence: enabled } });
      toast.success('Paramètre enregistré.');
      await mutate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Paramètres" description="Comportement du bot et apparence du site." />
      <Panel title="Présence des membres" className="max-w-2xl" bodyClassName="space-y-4">
        <ToggleRow
          title="Afficher le statut en ligne des membres"
          description="Désactivé par défaut."
          checked={data.bot.enablePresence}
          disabled={busy}
          onChange={(v) => void toggle(v)}
        />
        <p className="rounded-lg bg-bg px-3 py-2.5 text-xs text-muted">
          Nécessite l’intent privilégié « Presence » dans le Developer Portal et
          <code className="mx-1 rounded bg-elevated px-1 font-mono">ENABLE_PRESENCE_INTENT=true</code> côté serveur, puis un redémarrage du bot.
        </p>
      </Panel>
      {can('config.write') && <AppearanceSettings saved={data.appearance} />}
    </div>
  );
}
