'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';

export default function SettingsPage() {
  const { data, mutate } = useApi<{ bot: { enablePresence: boolean } }>('/api/v1/config');
  const [busy, setBusy] = useState(false);
  if (!data) return null;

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
      <h1 className="text-xl font-semibold">Paramètres du bot</h1>
      <section className="max-w-xl space-y-3 rounded-lg border border-line bg-surface p-5">
        <h2 className="font-medium">Présence des membres</h2>
        <p className="text-sm text-muted">
          Affiche le statut en ligne des membres. Nécessite l’intent privilégié « Presence » dans le Developer Portal et
          <code className="mx-1 rounded bg-elevated px-1">ENABLE_PRESENCE_INTENT=true</code> côté serveur, puis un redémarrage du bot.
          Désactivé par défaut.
        </p>
        <Button disabled={busy} variant={data.bot.enablePresence ? 'secondary' : 'primary'} onClick={() => void toggle(!data.bot.enablePresence)}>
          {data.bot.enablePresence ? 'Désactiver' : 'Activer'}
        </Button>
      </section>
    </div>
  );
}
