'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface RuleDto { enabled: boolean; simulate: boolean; params: Record<string, number> }
export interface CustomRuleDto { id: string; name: string; enabled: boolean; simulate: boolean; sanctionTypes: string[]; minCount: number; windowDays: number; action: 'alert' | 'openCase' }
export interface WeeklyReportDto { enabled: boolean; channelId: string | null; weekday: number; hourUtc: number }
export interface AutomationsConfigDto { enabled: boolean; alertChannelId: string | null; rules: Record<string, RuleDto>; custom: CustomRuleDto[]; weeklyReport: WeeklyReportDto }
const WEEKDAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const TYPE_LABELS: Record<string, string> = { WARN: 'Avertissement', TIMEOUT: 'Mise en sourdine', KICK: 'Expulsion', SOFTBAN: 'Softban', BAN: 'Bannissement' };
const newId = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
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
  const patchCustom = (id: string, p: Partial<CustomRuleDto>) => setDraft({ ...draft, custom: draft.custom.map((c) => (c.id === id ? { ...c, ...p } : c)) });
  const addCustom = () => setDraft({ ...draft, custom: [...draft.custom, { id: newId(), name: 'Nouvelle règle', enabled: false, simulate: true, sanctionTypes: ['WARN'], minCount: 3, windowDays: 30, action: 'alert' }] });
  const customName = (ruleId: string) => draft.custom.find((c) => `custom:${c.id}` === ruleId)?.name ?? ruleId;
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
      <div className="space-y-3 rounded-md border border-line p-3">
        <div>
          <h3 className="text-sm font-medium">Rapport hebdomadaire</h3>
          <p className="text-xs text-muted">Publie chaque semaine une synthèse (activité, arrivées, modération, récidivistes) dans un salon. Compteurs agrégés uniquement. Désactivé par défaut.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Activer le rapport hebdomadaire" checked={draft.weeklyReport.enabled} disabled={!canWrite} onChange={(e) => setDraft({ ...draft, weeklyReport: { ...draft.weeklyReport, enabled: e.target.checked } })} />Activé</label>
          <label className="space-y-1 text-xs text-muted">Salon
            <select aria-label="Salon du rapport" className="block h-9 rounded-md border border-line bg-bg px-2 text-sm text-fg" disabled={!canWrite} value={draft.weeklyReport.channelId ?? ''} onChange={(e) => setDraft({ ...draft, weeklyReport: { ...draft.weeklyReport, channelId: e.target.value || null } })}>
              <option value="">Choisir…</option>
              {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted">Jour
            <select aria-label="Jour du rapport" className="block h-9 rounded-md border border-line bg-bg px-2 text-sm text-fg" disabled={!canWrite} value={draft.weeklyReport.weekday} onChange={(e) => setDraft({ ...draft, weeklyReport: { ...draft.weeklyReport, weekday: Number(e.target.value) } })}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted">Heure (UTC)<Input className="w-20" inputMode="numeric" aria-label="Heure du rapport (UTC)" value={draft.weeklyReport.hourUtc} disabled={!canWrite} onChange={(e) => setDraft({ ...draft, weeklyReport: { ...draft.weeklyReport, hourUtc: Number(e.target.value) } })} /></label>
          {canWrite && (
            <Button size="sm" disabled={!config.weeklyReport.channelId} title="Publie le rapport maintenant dans le salon enregistré" onClick={() => void apiFetch('/api/v1/reports/weekly/send', { method: 'POST', body: {} }).then(() => toast.success('Rapport publié.')).catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Envoi impossible.'))}>Publier maintenant</Button>
          )}
        </div>
      </div>
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-medium">Règles personnalisées</h3>
            <p className="text-xs text-muted">« Quand un membre cumule au moins N sanctions des types choisis sur M jours, alerter l’équipe ou ouvrir un dossier. » Jamais de sanction automatique.</p>
          </div>
          {canWrite && draft.custom.length < 20 && <Button size="sm" onClick={addCustom}><Plus className="h-4 w-4" aria-hidden />Ajouter une règle</Button>}
        </div>
        {draft.custom.length === 0 && <p className="text-sm text-muted">Aucune règle personnalisée.</p>}
        {draft.custom.map((c) => (
          <div key={c.id} className="space-y-3 rounded-md border border-line p-3">
            <div className="flex flex-wrap items-center gap-3">
              <Input className="max-w-xs" aria-label="Nom de la règle" maxLength={60} value={c.name} disabled={!canWrite} onChange={(e) => patchCustom(c.id, { name: e.target.value })} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label={`Activer ${c.name}`} checked={c.enabled} disabled={!canWrite} onChange={(e) => patchCustom(c.id, { enabled: e.target.checked })} />Active</label>
              <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" aria-label={`Simulation ${c.name}`} checked={c.simulate} disabled={!canWrite} onChange={(e) => patchCustom(c.id, { simulate: e.target.checked })} />Simulation</label>
              {c.enabled && (c.simulate ? <Badge tone="warning">Simulation</Badge> : <Badge tone="success">Actif</Badge>)}
              {canWrite && <button type="button" aria-label={`Supprimer ${c.name}`} className="ml-auto rounded p-1 text-muted hover:text-danger" onClick={() => setDraft({ ...draft, custom: draft.custom.filter((x) => x.id !== c.id) })}><Trash2 className="h-4 w-4" /></button>}
            </div>
            <fieldset className="flex flex-wrap gap-3 text-sm" disabled={!canWrite}>
              <legend className="mb-1 text-xs text-muted">Types de sanction comptés</legend>
              {Object.entries(TYPE_LABELS).map(([t, label]) => (
                <label key={t} className="flex items-center gap-1.5"><input type="checkbox" checked={c.sanctionTypes.includes(t)} onChange={(e) => patchCustom(c.id, { sanctionTypes: e.target.checked ? [...c.sanctionTypes, t] : c.sanctionTypes.filter((x) => x !== t) })} />{label}</label>
              ))}
            </fieldset>
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1 text-xs text-muted">Nombre minimal<Input className="w-24" inputMode="numeric" value={c.minCount} disabled={!canWrite} onChange={(e) => patchCustom(c.id, { minCount: Number(e.target.value) })} /></label>
              <label className="space-y-1 text-xs text-muted">Période (jours)<Input className="w-24" inputMode="numeric" value={c.windowDays} disabled={!canWrite} onChange={(e) => patchCustom(c.id, { windowDays: Number(e.target.value) })} /></label>
              <label className="space-y-1 text-xs text-muted">Action
                <select aria-label="Action" className="block h-9 rounded-md border border-line bg-bg px-2 text-sm text-fg" disabled={!canWrite} value={c.action} onChange={(e) => patchCustom(c.id, { action: e.target.value as CustomRuleDto['action'] })}>
                  <option value="alert">Alerter l’équipe</option>
                  <option value="openCase">Ouvrir un dossier</option>
                </select>
              </label>
            </div>
            {c.sanctionTypes.length === 0 && <p className="text-xs text-danger">Choisissez au moins un type de sanction.</p>}
          </div>
        ))}
      </div>
      {canWrite && <Button variant="primary" disabled={busy} onClick={() => void onSave(draft)}>Enregistrer</Button>}
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Derniers déclenchements</h3>
        {!events || events.items.length === 0 ? <p className="text-sm text-muted">Aucun déclenchement enregistré.</p> : (
          <ul className="space-y-1 text-sm">{events.items.map((e) => <li key={e.id}>{formatDate(e.at)} — {META[e.ruleId]?.label ?? customName(e.ruleId)} {e.simulated && <Badge tone="warning">simulé</Badge>} <span className="text-muted">{e.outcome}{e.userId ? ` · ${e.userId}` : ''}</span></li>)}</ul>
        )}
      </div>
    </section>
  );
}
