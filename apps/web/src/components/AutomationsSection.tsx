'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface RuleDto { enabled: boolean; simulate: boolean; params: Record<string, number> }
export interface AutomationsConfigDto { enabled: boolean; alertChannelId: string | null; rules: Record<string, RuleDto> }
interface EventDto { id: string; at: string; ruleId: string; userId: string | null; simulated: boolean; outcome: string }

const META: Record<string, { label: string; description: string; params: Record<string, string> }> = {
  sanctionThresholdAlert: { label: 'Alerte au seuil de sanctions', description: 'Prévient l’équipe quand un membre atteint un nombre de sanctions sur une période.', params: { threshold: 'Seuil (sanctions)', windowDays: 'Période (jours)' } },
  firstSanctionCase: { label: 'Dossier à la première sanction', description: 'Ouvre un dossier de modération quand un membre reçoit sa première sanction.', params: {} },
  joinNotification: { label: 'Alerte compte récent', description: 'Prévient l’équipe quand un compte très récent rejoint le serveur.', params: { maxAccountAgeDays: 'Âge maximal du compte (jours)' } },
  spamAlert: { label: 'Alerte rafale de messages', description: 'Prévient l’équipe quand un membre envoie beaucoup de messages en peu de temps.', params: { messages: 'Messages', windowSeconds: 'Fenêtre (secondes)' } },
  repeatBehaviorAlert: { label: 'Alerte comportement répété', description: 'Prévient l’équipe quand un membre reçoit plusieurs fois la même sanction.', params: { occurrences: 'Occurrences', windowDays: 'Période (jours)' } },
};

/** Automatisations : alertes et annotations uniquement, jamais de sanction automatique. Simulation par défaut. */
export function AutomationsSection({ config, channels, canWrite, onSave, busy }: { config: AutomationsConfigDto; channels: { id: string; name: string }[]; canWrite: boolean; onSave: (body: AutomationsConfigDto) => Promise<void>; busy: boolean }) {
  const [draft, setDraft] = useState(config);
  useEffect(() => setDraft(config), [config]);
  const { data: events } = useApi<{ items: EventDto[] }>('/api/v1/automations/events?limit=20');
  const patch = (id: string, p: Partial<RuleDto>) => setDraft({ ...draft, rules: { ...draft.rules, [id]: { ...draft.rules[id]!, ...p } } });
  const param = (id: string, k: string, v: number) => patch(id, { params: { ...draft.rules[id]!.params, [k]: v } });
  return (
    <section className="space-y-4 rounded-xl border border-line bg-surface p-5" aria-label="Automatisations">
      <div>
        <h2 className="font-medium">Automatisations</h2>
        <p className="text-xs text-muted">Elles préviennent ou annotent : aucune ne sanctionne automatiquement. Chaque règle démarre désactivée et en simulation (elle journalise ce qu’elle ferait).</p>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.enabled} disabled={!canWrite} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />Automatisations activées</label>
      <label className="block text-sm">
        <span className="text-muted">Salon des alertes</span>
        <select aria-label="Salon des alertes" className="mt-1 h-9 w-full max-w-xs rounded-md border border-line bg-bg px-2" disabled={!canWrite} value={draft.alertChannelId ?? ''} onChange={(e) => setDraft({ ...draft, alertChannelId: e.target.value || null })}>
          <option value="">Aucun (journal seulement)</option>
          {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
        </select>
      </label>
      <div className="space-y-3">
        {Object.entries(META).map(([id, m]) => {
          const r = draft.rules[id];
          if (!r) return null;
          return (
            <div key={id} className="space-y-2 rounded-md border border-line p-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" aria-label={`Activer ${m.label}`} checked={r.enabled} disabled={!canWrite} onChange={(e) => patch(id, { enabled: e.target.checked })} />{m.label}</label>
                <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" aria-label={`Simulation ${m.label}`} checked={r.simulate} disabled={!canWrite} onChange={(e) => patch(id, { simulate: e.target.checked })} />Simulation</label>
                {r.enabled && (r.simulate ? <Badge tone="warning">Simulation</Badge> : <Badge tone="success">Actif</Badge>)}
              </div>
              <p className="text-xs text-muted">{m.description}</p>
              <div className="flex flex-wrap gap-3">
                {Object.entries(m.params).map(([k, label]) => (
                  <label key={k} className="space-y-1 text-xs text-muted">{label}<Input className="w-28" inputMode="numeric" value={r.params[k] ?? ''} disabled={!canWrite} onChange={(e) => param(id, k, Number(e.target.value))} /></label>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {canWrite && <Button variant="primary" disabled={busy} onClick={() => void onSave(draft)}>Enregistrer</Button>}
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Derniers déclenchements</h3>
        {!events || events.items.length === 0 ? <p className="text-sm text-muted">Aucun déclenchement enregistré.</p> : (
          <ul className="space-y-1 text-sm">{events.items.map((e) => <li key={e.id}>{formatDate(e.at)} — {META[e.ruleId]?.label ?? e.ruleId} {e.simulated && <Badge tone="warning">simulé</Badge>} <span className="text-muted">{e.outcome}{e.userId ? ` · ${e.userId}` : ''}</span></li>)}</ul>
        )}
      </div>
    </section>
  );
}
