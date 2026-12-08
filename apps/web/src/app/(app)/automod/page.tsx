'use client';

import { Bot, FlaskConical, Plus, Trash2, Zap } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { UserChip } from '@/components/UserChip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useIdentities } from '@/lib/identities';
import type { Page } from '@/lib/types';

interface Rule { id: string; name: string; type: string; enabled: boolean; simulate: boolean; config: Record<string, unknown>; actions: { type: string }[] }
interface Hit { id: string; ruleName: string; userId: string; reason: string; simulated: boolean; actionsTaken: string[]; createdAt: string }

/** Champ principal éditable par type de règle (les autres paramètres gardent leurs valeurs par défaut sûres). */
const MAIN_FIELD: Record<string, { key: string; label: string; kind: 'number' | 'list'; fallback: unknown }> = {
  spam: { key: 'maxMessages', label: 'Messages max', kind: 'number', fallback: 6 },
  repeat: { key: 'maxDuplicates', label: 'Répétitions max', kind: 'number', fallback: 3 },
  mentions: { key: 'maxMentions', label: 'Mentions max', kind: 'number', fallback: 5 },
  links: { key: 'allowDomains', label: 'Domaines autorisés (séparés par des virgules)', kind: 'list', fallback: [] },
  invites: { key: 'allowCodes', label: 'Codes d’invitation autorisés', kind: 'list', fallback: [] },
  blacklist: { key: 'words', label: 'Mots interdits (séparés par des virgules)', kind: 'list', fallback: [] },
  flood: { key: 'maxLines', label: 'Lignes max', kind: 'number', fallback: 15 },
  length: { key: 'maxLength', label: 'Longueur max', kind: 'number', fallback: 1500 },
  charRepeat: { key: 'maxRun', label: 'Répétition max', kind: 'number', fallback: 12 },
  newAccount: { key: 'minAgeDays', label: 'Âge minimum (jours)', kind: 'number', fallback: 3 },
};

export default function AutomodPage() {
  const { can } = useAuth();
  const canWrite = can('automod.write');
  const { data: rules, mutate } = useApi<{ rules: Rule[]; labels: Record<string, string> }>('/api/v1/automod/rules');
  const { data: hits, mutate: refreshHits } = useApi<Page<Hit>>('/api/v1/automod/hits?pageSize=25');
  const { data: cfg, mutate: refreshCfg } = useApi<{ automod: { enabled: boolean } }>('/api/v1/config');
  const [name, setName] = useState('');
  const [type, setType] = useState('mentions');
  const [value, setValue] = useState('');
  const [deleting, setDeleting] = useState<Rule | null>(null);
  const identities = useIdentities(hits?.items.map((h) => h.userId) ?? []);

  async function run(promise: Promise<unknown>, ok: string) {
    try {
      await promise;
      toast.success(ok);
      await Promise.all([mutate(), refreshHits(), refreshCfg()]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Action impossible.');
    }
  }

  function create() {
    const field = MAIN_FIELD[type]!;
    const parsed = field.kind === 'number' ? (value.trim() ? Number(value) : field.fallback) : value.split(',').map((s) => s.trim()).filter(Boolean);
    return run(
      apiFetch('/api/v1/automod/rules', {
        method: 'POST',
        body: { name, type, config: { [field.key]: parsed }, actions: [{ type: 'delete' }, { type: 'notify' }] },
      }),
      'Règle créée en simulation.',
    ).then(() => { setName(''); setValue(''); });
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Automodération"
        description="Les nouvelles règles démarrent désactivées et en simulation : elles journalisent ce qu’elles feraient sans rien appliquer. Le staff n’est jamais sanctionné automatiquement."
        actions={cfg && (
          <span className="flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 text-xs">
            Module {cfg.automod.enabled ? 'activé' : 'désactivé'}
            <Switch label="Activer le module d’automodération" checked={cfg.automod.enabled} disabled={!canWrite} onChange={(v) => void run(apiFetch('/api/v1/config/automod', { method: 'PUT', body: { enabled: v } }), 'Module mis à jour.')} />
          </span>
        )}
      />

      {canWrite && (
        <Panel title="Nouvelle règle">
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(); }}>
            <Input className="max-w-48" placeholder="Nom" aria-label="Nom de la règle" value={name} onChange={(e) => setName(e.target.value)} />
            <Select aria-label="Type de règle" value={type} onChange={(e) => { setType(e.target.value); setValue(''); }}>
              {Object.entries(rules?.labels ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Input className="max-w-sm" placeholder={MAIN_FIELD[type]?.label} aria-label="Paramètre principal" value={value} onChange={(e) => setValue(e.target.value)} />
            <Button type="submit" variant="primary" disabled={!name.trim()}><Plus className="h-4 w-4" aria-hidden />Créer en simulation</Button>
          </form>
        </Panel>
      )}

      <DataTable
        rows={rules?.rules}
        loading={!rules}
        summary={rules ? `${rules.rules.length} règle${rules.rules.length > 1 ? 's' : ''}` : undefined}
        rowActions={(r) => (canWrite ? [{ label: 'Supprimer la règle', icon: Trash2, danger: true, onSelect: () => setDeleting(r) }] : [])}
        rowKey={(r) => r.id}
        empty={{ icon: Bot, title: 'Aucune règle', description: 'Créez une première règle : elle démarrera en simulation.' }}
        columns={[
          { key: 'name', header: 'Règle', cell: (r) => <span><span className="font-medium">{r.name}</span><br /><span className="text-xs text-muted">{rules?.labels[r.type] ?? r.type}</span></span> },
          { key: 'actions', header: 'Actions', cell: (r) => r.actions.map((a) => a.type).join(', ') || '—' },
          { key: 'state', header: 'État', cell: (r) => (!r.enabled ? <Badge>Désactivée</Badge> : r.simulate ? <Badge tone="warning">Simulation</Badge> : <Badge tone="danger">Active</Badge>) },
          {
            key: 'ctl', header: '', cell: (r) => canWrite && (
              <span className="flex items-center justify-end gap-3">
                <Button size="sm" variant="ghost" onClick={() => void run(apiFetch(`/api/v1/automod/rules/${r.id}`, { method: 'PATCH', body: { simulate: !r.simulate } }), r.simulate ? 'Règle en mode réel.' : 'Règle en simulation.')}>{r.simulate ? <Zap className="h-3.5 w-3.5" aria-hidden /> : <FlaskConical className="h-3.5 w-3.5" aria-hidden />}{r.simulate ? 'Passer en réel' : 'Repasser en simulation'}</Button>
                <Switch label={`${r.enabled ? 'Désactiver' : 'Activer'} la règle ${r.name}`} checked={r.enabled} onChange={() => void run(apiFetch(`/api/v1/automod/rules/${r.id}`, { method: 'PATCH', body: { enabled: !r.enabled } }), r.enabled ? 'Règle désactivée.' : 'Règle activée.')} />
              </span>
            ),
          },
        ]}
      />

      <section className="space-y-2" aria-label="Détections récentes">
        <h2 className="font-display text-[15px] font-medium">Détections récentes</h2>
        <DataTable
          rows={hits?.items}
          loading={!hits}
          rowKey={(h) => h.id}
          empty={{ icon: Bot, title: 'Aucune détection' }}
          columns={[
            { key: 'date', header: 'Date', cell: (h) => <span className="whitespace-nowrap text-muted">{formatDate(h.createdAt)}</span> },
            { key: 'rule', header: 'Règle', cell: (h) => h.ruleName },
            { key: 'user', header: 'Membre', cell: (h) => <UserChip id={h.userId} identity={identities[h.userId]} link /> },
            { key: 'reason', header: 'Détail', cell: (h) => h.reason },
            { key: 'mode', header: 'Mode', cell: (h) => (h.simulated ? <Badge tone="warning">Simulation</Badge> : <Badge tone="danger">{h.actionsTaken.join(', ') || 'Aucune action'}</Badge>) },
          ]}
        />
      </section>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Supprimer la règle"
        description={`La règle « ${deleting?.name ?? ''} » sera supprimée définitivement ; son historique de détections est conservé.`}
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          await apiFetch(`/api/v1/automod/rules/${deleting.id}`, { method: 'DELETE' });
          toast.success('Règle supprimée.');
          await mutate();
        }}
      />
    </div>
  );
}
