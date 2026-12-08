'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Field, ToggleRow } from '@/components/Form';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ConfigBackup } from '@/components/ConfigBackup';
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
  moderation: { warnExpiryDays: number | null; defaultTimeoutMs: number; dmPerHourPerModerator: number; reasonPresets?: string[] };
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
  const [presets, setPresets] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setLogging(data.logging);
    setWarnDays(data.moderation.warnExpiryDays?.toString() ?? '');
    setDmLimit(String(data.moderation.dmPerHourPerModerator));
    setPresets((data.moderation.reasonPresets ?? []).join('\n'));
  }, [data]);

  if (!logging || !data) {
    return (
      <div className="space-y-6" aria-busy="true">
        <PageHeader title="Configuration" />
        <Skeleton className="h-56 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }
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
    <div className="space-y-6">
      <PageHeader title="Configuration" description="Règles de modération, journalisation et rétention des données du serveur." />
      {!canWrite && <p role="status" className="rounded-lg border border-line bg-surface px-4 py-2.5 text-[13px] text-muted">Lecture seule : vous n’avez pas la permission de modifier la configuration.</p>}

      <Panel title="Modération" bodyClassName="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Expiration des avertissements" hint="En jours. Vide : les avertissements n’expirent jamais.">
            <Input className="max-w-48" inputMode="numeric" value={warnDays} onChange={(e) => setWarnDays(e.target.value)} disabled={!canWrite} />
          </Field>
          <Field label="Messages privés par modérateur" hint="Limite par heure, pour éviter l’envoi en masse.">
            <Input className="max-w-48" inputMode="numeric" value={dmLimit} onChange={(e) => setDmLimit(e.target.value)} disabled={!canWrite} />
          </Field>
        </div>
        <Field label="Motifs prédéfinis" hint="Un motif par ligne (25 au maximum). Proposés en autocomplétion sur le champ « motif » des commandes.">
          <textarea aria-label="Motifs prédéfinis" rows={5} maxLength={2600} className="w-full max-w-xl rounded-md border border-line bg-surface px-3 py-2 text-[13px]" value={presets} onChange={(e) => setPresets(e.target.value)} disabled={!canWrite} />
        </Field>
        {canWrite && (
          <Button disabled={busy} variant="primary" onClick={() => void save('moderation', { warnExpiryDays: warnDays.trim() ? Number(warnDays) : null, dmPerHourPerModerator: Number(dmLimit), reasonPresets: presets.split('\n').map((l) => l.trim()).filter(Boolean) })}>
            Enregistrer la modération
          </Button>
        )}
      </Panel>

      <ConfigBackup canExport={can('config.read')} canImport={canWrite} onImported={() => void mutate()} />

      <Panel title="Journalisation" bodyClassName="space-y-5">
        <ToggleRow title="Journalisation activée" description="Enregistre les événements du serveur dans la base de données." checked={logging.enabled} disabled={!canWrite} onChange={(v) => setLogging({ ...logging, enabled: v })} />
        <ToggleRow title="Conserver le contenu des messages supprimés et modifiés" description="Donnée sensible : désactivé par défaut, purgé selon la rétention." checked={logging.logMessages} disabled={!canWrite} onChange={(v) => setLogging({ ...logging, logMessages: v })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Rétention des journaux" hint="En jours.">
            <Input className="max-w-48" inputMode="numeric" value={logging.retentionDays} disabled={!canWrite} onChange={(e) => setLogging({ ...logging, retentionDays: Number(e.target.value) })} />
          </Field>
          <Field label="Rétention du contenu des messages" hint="En jours.">
            <Input className="max-w-48" inputMode="numeric" value={logging.messageRetentionDays} disabled={!canWrite} onChange={(e) => setLogging({ ...logging, messageRetentionDays: Number(e.target.value) })} />
          </Field>
          {([['activityRetentionDays', 'Rétention de l’activité détaillée', 'En jours : messages, vocal, rôles, pseudonymes.'], ['aggregateRetentionDays', 'Rétention des statistiques agrégées', 'En jours.'], ['auditRetentionDays', 'Rétention du journal d’audit', 'En jours. Exportez avant la purge si besoin.']] as const).map(([k, label, hint]) => (
            <Field key={k} label={label} hint={hint}>
              <Input className="max-w-48" inputMode="numeric" value={logging[k]} disabled={!canWrite} onChange={(e) => setLogging({ ...logging, [k]: Number(e.target.value) })} />
            </Field>
          ))}
        </div>
        <div>
          <h3 className="text-[13px] font-medium">Salons de journalisation</h3>
          <p className="mt-0.5 text-xs text-muted">Choisissez où publier chaque catégorie d’événements, ou laissez en base de données seulement.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <Field key={key} label={label}>
                <Select
                  className="w-full"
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
                </Select>
              </Field>
            ))}
          </div>
        </div>
        {canWrite && <Button disabled={busy} variant="primary" onClick={() => void save('logging', logging)}>Enregistrer la journalisation</Button>}
      </Panel>
      <AutomationsSection config={data.automations} channels={textChannels} canWrite={canWrite && can('audit.settings')} onSave={(body) => save('automations', body)} busy={busy} />
    </div>
  );
}
