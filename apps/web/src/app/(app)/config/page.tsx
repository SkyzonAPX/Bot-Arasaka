'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { AutomationsSection, type AutomationsConfigDto } from '@/components/AutomationsSection';

const CATEGORY_LABELS: Record<string, string> = {
  member_join: 'Arrivées', member_leave: 'Départs', ban: 'Bannissements', unban: 'Débannissements', timeout: 'Exclusions', warn: 'Avertissements',
  nickname: 'Pseudonymes', member_roles: 'Rôles des membres', message_delete: 'Messages supprimés', message_edit: 'Messages modifiés',
  channel: 'Salons', server_role: 'Rôles du serveur', permissions: 'Permissions', moderator_action: 'Actions des modérateurs',
  anti_raid: 'Anti-raid', automatic: 'Actions automatiques', voice: 'Vocal',
};

interface Config {
  logging: { enabled: boolean; logMessages: boolean; channels: Record<string, string>; ignoredChannelIds: string[]; retentionDays: number; messageRetentionDays: number; activityRetentionDays: number; aggregateRetentionDays: number; auditRetentionDays: number };
  automations: AutomationsConfigDto;
  moderation: { warnExpiryDays: number | null; defaultTimeoutMs: number; dmPerHourPerModerator: number };
}
interface Channel { id: string; name: string; type: string }

export default function ConfigPage() {
  const { can } = useAuth();
  const canWrite = can('config.write');
  const { data, mutate } = useApi<Config>('/api/v1/config');
  const { data: chans } = useApi<{ channels: Channel[] }>('/api/v1/discord/channels');
  const [logging, setLogging] = useState<Config['logging'] | null>(null);
  const [warnDays, setWarnDays] = useState('');
  const [dmLimit, setDmLimit] = useState('20');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setLogging(data.logging);
    setWarnDays(data.moderation.warnExpiryDays?.toString() ?? '');
    setDmLimit(String(data.moderation.dmPerHourPerModerator));
  }, [data]);

  if (!logging || !data) return <Skeleton className="h-64 w-full" />;
  const textChannels = (chans?.channels ?? []).filter((c) => c.type === 'text');

  async function save(module: string, body: unknown) {
    setBusy(true);
    try {
      await apiFetch(`/api/v1/config/${module}`, { method: 'PUT', body });
      toast.success('Configuration enregistrée.');
      await mutate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <h1 className="text-xl font-semibold">Configuration</h1>
      {!canWrite && <p className="text-sm text-muted">Lecture seule : vous n’avez pas la permission de modifier la configuration.</p>}

      <section className="space-y-4 rounded-lg border border-line bg-surface p-5" aria-label="Modération">
        <h2 className="font-medium">Modération</h2>
        <label className="block text-sm">
          <span className="text-muted">Expiration des avertissements (jours, vide = jamais)</span>
          <Input className="mt-1 max-w-48" inputMode="numeric" value={warnDays} onChange={(e) => setWarnDays(e.target.value)} disabled={!canWrite} />
        </label>
        <label className="block text-sm">
          <span className="text-muted">Messages privés par modérateur et par heure</span>
          <Input className="mt-1 max-w-48" inputMode="numeric" value={dmLimit} onChange={(e) => setDmLimit(e.target.value)} disabled={!canWrite} />
        </label>
        {canWrite && (
          <Button disabled={busy} variant="primary" onClick={() => void save('moderation', { warnExpiryDays: warnDays.trim() ? Number(warnDays) : null, dmPerHourPerModerator: Number(dmLimit) })}>
            Enregistrer
          </Button>
        )}
      </section>

      <section className="space-y-4 rounded-lg border border-line bg-surface p-5" aria-label="Journalisation">
        <h2 className="font-medium">Journalisation</h2>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={logging.enabled} disabled={!canWrite} onChange={(e) => setLogging({ ...logging, enabled: e.target.checked })} />Journalisation activée</label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={logging.logMessages} disabled={!canWrite} onChange={(e) => setLogging({ ...logging, logMessages: e.target.checked })} />
          <span>Conserver le contenu des messages supprimés et modifiés<br /><span className="text-xs text-muted">Donnée sensible : désactivé par défaut, purgé selon la rétention.</span></span>
        </label>
        <label className="block text-sm">
          <span className="text-muted">Rétention des journaux (jours)</span>
          <Input className="mt-1 max-w-48" inputMode="numeric" value={logging.retentionDays} disabled={!canWrite} onChange={(e) => setLogging({ ...logging, retentionDays: Number(e.target.value) })} />
        </label>
        <label className="block text-sm">
          <span className="text-muted">Rétention du contenu des messages (jours)</span>
          <Input className="mt-1 max-w-48" inputMode="numeric" value={logging.messageRetentionDays} disabled={!canWrite} onChange={(e) => setLogging({ ...logging, messageRetentionDays: Number(e.target.value) })} />
        </label>
        {([['activityRetentionDays', 'Rétention de l’activité détaillée (jours) : messages, vocal, rôles, pseudonymes'], ['aggregateRetentionDays', 'Rétention des statistiques agrégées (jours)'], ['auditRetentionDays', 'Rétention du journal d’audit (jours) : exportez avant la purge si besoin']] as const).map(([k, label]) => (
          <label key={k} className="block text-sm">
            <span className="text-muted">{label}</span>
            <Input className="mt-1 max-w-48" inputMode="numeric" value={logging[k]} disabled={!canWrite} onChange={(e) => setLogging({ ...logging, [k]: Number(e.target.value) })} />
          </label>
        ))}
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
            <label key={key} className="block text-sm">
              <span className="text-muted">{label}</span>
              <select
                className="mt-1 h-9 w-full rounded-md border border-line bg-bg px-2"
                disabled={!canWrite}
                value={logging.channels[key] ?? ''}
                onChange={(e) => {
                  const channels = { ...logging.channels };
                  if (e.target.value) channels[key] = e.target.value;
                  else delete channels[key];
                  setLogging({ ...logging, channels });
                }}
              >
                <option value="">Base de données seulement</option>
                {textChannels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
              </select>
            </label>
          ))}
        </div>
        {canWrite && <Button disabled={busy} variant="primary" onClick={() => void save('logging', logging)}>Enregistrer</Button>}
      </section>
      <AutomationsSection config={data.automations} channels={textChannels} canWrite={canWrite && can('audit.settings')} onSave={(body) => save('automations', body)} busy={busy} />
    </div>
  );
}
