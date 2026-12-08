'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, ToggleRow } from '@/components/Form';
import { FormSheet, runAction, useTextChannels } from '@/components/messages/shared';
import { ACTION_LABELS, EMPTY_ACTION, OPTION_TYPES, SCRIPT_TEMPLATE, type CmdAction, type CmdOption, type CustomCommand, type OptionType } from '@/components/commands/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

interface Draft {
  name: string; description: string; kind: 'actions' | 'script'; options: CmdOption[]; actions: CmdAction[]; script: string;
  allowedRoleIds: string[]; cooldownSeconds: number; ephemeral: boolean; enabled: boolean;
}
const EMPTY: Draft = { name: '', description: '', kind: 'actions', options: [], actions: [{ type: 'reply', content: '' }], script: SCRIPT_TEMPLATE, allowedRoleIds: [], cooldownSeconds: 0, ephemeral: false, enabled: true };
const VARS = ['{user}', '{username}', '{server}', '{members}'];

interface DiscordRole { id: string; name: string; managed: boolean }

/** Éditeur de commande : identité, options, actions simples ou script JavaScript, accès et délai. */
export function CommandEditor({ command, open, onOpenChange, onSaved, canScript }: { command: CustomCommand | null; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => Promise<unknown>; canScript: boolean }) {
  const [d, setD] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const { channels } = useTextChannels();
  const { data: rolesData } = useApi<{ roles: DiscordRole[] }>('/api/v1/discord/roles', { revalidateOnFocus: false });
  const roles = (rolesData?.roles ?? []).filter((r) => r.name !== '@everyone');
  const assignable = roles.filter((r) => !r.managed);

  useEffect(() => {
    if (!open) return;
    setD(command ? {
      name: command.name, description: command.description, kind: command.kind, options: command.options, actions: command.actions.length ? command.actions : EMPTY.actions,
      script: command.script ?? SCRIPT_TEMPLATE, allowedRoleIds: command.allowedRoleIds, cooldownSeconds: command.cooldownSeconds, ephemeral: command.ephemeral, enabled: command.enabled,
    } : EMPTY);
  }, [open, command]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setOption = (i: number, patch: Partial<CmdOption>) => set('options', d.options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const setAction = (i: number, a: CmdAction) => set('actions', d.actions.map((x, j) => (j === i ? a : x)));
  const lockedScript = command?.kind === 'script' && !canScript;

  const valid = d.name.trim() !== '' && d.description.trim() !== '' && (d.kind === 'script' ? d.script.trim() !== '' : d.actions.length > 0);

  async function save() {
    setBusy(true);
    const body = {
      ...d, name: d.name.trim().toLowerCase(), description: d.description.trim(),
      actions: d.kind === 'actions' ? d.actions.map((a) => (a.type === 'random_reply' ? { ...a, choices: a.choices.filter((c) => c.trim()) } : a)) : [],
      script: d.kind === 'script' ? d.script : '',
    };
    const ok = await runAction(apiFetch(command ? `/api/v1/custom-commands/${command.id}` : '/api/v1/custom-commands', { method: command ? 'PUT' : 'POST', body }), command ? 'Commande enregistrée.' : 'Commande créée.', [onSaved]);
    setBusy(false);
    if (ok) onOpenChange(false);
  }

  const roleSelect = (value: string, onChange: (v: string) => void) => (
    <Select className="w-full" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choisir un rôle…</option>
      {assignable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
    </Select>
  );

  return (
    <FormSheet open={open} onOpenChange={onOpenChange} title={command ? `Modifier /${command.name}` : 'Nouvelle commande'} description="La commande apparaît dans Discord dès l’enregistrement (publication automatique)." submitLabel={command ? 'Enregistrer' : 'Créer la commande'} busyLabel="Enregistrement…" busy={busy} canSubmit={valid && !lockedScript} onSubmit={() => void save()}>
      {lockedScript && <p className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning ring-1 ring-warning/25">Cette commande exécute du JavaScript : il faut la permission « command.script » pour la modifier.</p>}
      <fieldset disabled={lockedScript} className="space-y-5 disabled:opacity-60">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nom" hint="Minuscules, chiffres, - et _"><div className="flex items-center gap-1"><span className="text-muted">/</span><Input value={d.name} maxLength={32} onChange={(e) => set('name', e.target.value.toLowerCase().replace(/\s+/g, '-'))} placeholder="de" /></div></Field>
          <Field label="Description" hint="Affichée dans Discord"><Input value={d.description} maxLength={100} onChange={(e) => set('description', e.target.value)} placeholder="Lance un dé" /></Field>
        </div>

        <section className="space-y-2" aria-label="Options">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium">Options <span className="font-normal text-muted">(paramètres saisis par le membre)</span></p>
            <Button type="button" size="sm" variant="ghost" disabled={d.options.length >= 5} onClick={() => set('options', [...d.options, { name: '', description: '', type: 'string', required: false }])}><Plus className="h-4 w-4" aria-hidden />Ajouter</Button>
          </div>
          {d.options.map((o, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 rounded-lg border border-line-soft p-2 sm:grid-cols-[8rem_1fr_9rem_auto_auto]">
              <Input aria-label="Nom de l’option" placeholder="nom" maxLength={32} value={o.name} onChange={(e) => setOption(i, { name: e.target.value.toLowerCase().replace(/\s+/g, '-') })} />
              <Input aria-label="Description de l’option" placeholder="description" maxLength={100} value={o.description} onChange={(e) => setOption(i, { description: e.target.value })} />
              <Select className="col-span-2 sm:col-span-1" aria-label="Type" value={o.type} onChange={(e) => setOption(i, { type: e.target.value as OptionType })}>{OPTION_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
              <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={o.required} onChange={(e) => setOption(i, { required: e.target.checked })} />Requis</label>
              <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-danger" aria-label="Retirer l’option" onClick={() => set('options', d.options.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" aria-hidden /></Button>
            </div>
          ))}
          {d.options.length > 0 && <p className="text-xs text-muted">Les options requises doivent venir avant les autres. Utilisables dans les textes avec <code className="font-mono">{'{opt.nom}'}</code>{d.kind === 'script' && <> ou <code className="font-mono">ctx.options.nom</code></>}.</p>}
        </section>

        <div className="space-y-3">
          <Segmented label="Type de commande" value={d.kind} onChange={(v) => set('kind', v as Draft['kind'])} options={canScript || d.kind === 'script' ? [['actions', 'Actions simples'], ['script', 'Script JavaScript']] : [['actions', 'Actions simples']]} />

          {d.kind === 'actions' ? (
            <section className="space-y-2" aria-label="Actions">
              <p className="text-xs text-muted">Exécutées dans l’ordre. Variables : {VARS.map((v) => <code key={v} className="mr-1 font-mono">{v}</code>)} Les actions concernent toujours le membre qui lance la commande.</p>
              {d.actions.map((a, i) => (
                <div key={i} className="space-y-2 rounded-lg border border-line-soft p-3">
                  <div className="flex items-center gap-2">
                    <Select className="flex-1" aria-label="Type d’action" value={a.type} onChange={(e) => setAction(i, EMPTY_ACTION[e.target.value as CmdAction['type']])}>
                      {(Object.keys(ACTION_LABELS) as CmdAction['type'][]).map((t) => <option key={t} value={t}>{ACTION_LABELS[t]}</option>)}
                    </Select>
                    <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-danger" aria-label="Retirer l’action" disabled={d.actions.length <= 1} onClick={() => set('actions', d.actions.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                  </div>
                  {(a.type === 'reply' || a.type === 'dm' || a.type === 'send_message') && (
                    <>
                      {a.type === 'send_message' && (
                        <Select className="w-full" aria-label="Salon" value={a.channelId} onChange={(e) => setAction(i, { ...a, channelId: e.target.value })}>
                          <option value="">Choisir un salon…</option>{channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
                        </Select>
                      )}
                      <Textarea rows={2} maxLength={2000} aria-label="Texte" placeholder="Texte du message…" value={a.content} onChange={(e) => setAction(i, { ...a, content: e.target.value })} />
                    </>
                  )}
                  {a.type === 'random_reply' && (
                    <div className="space-y-1.5">
                      {a.choices.map((c, k) => (
                        <div key={k} className="flex gap-2">
                          <Input aria-label={`Réponse ${k + 1}`} maxLength={500} value={c} placeholder={`Réponse ${k + 1}`} onChange={(e) => setAction(i, { ...a, choices: a.choices.map((x, j) => (j === k ? e.target.value : x)) })} />
                          <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label="Retirer la réponse" disabled={a.choices.length <= 2} onClick={() => setAction(i, { ...a, choices: a.choices.filter((_, j) => j !== k) })}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                        </div>
                      ))}
                      <Button type="button" size="sm" variant="ghost" disabled={a.choices.length >= 20} onClick={() => setAction(i, { ...a, choices: [...a.choices, ''] })}><Plus className="h-4 w-4" aria-hidden />Ajouter une réponse</Button>
                    </div>
                  )}
                  {(a.type === 'add_role' || a.type === 'remove_role') && roleSelect(a.roleId, (v) => setAction(i, { ...a, roleId: v }))}
                </div>
              ))}
              <Button type="button" size="sm" variant="secondary" disabled={d.actions.length >= 10} onClick={() => set('actions', [...d.actions, EMPTY_ACTION.reply])}><Plus className="h-4 w-4" aria-hidden />Ajouter une action</Button>
            </section>
          ) : (
            <section className="space-y-2" aria-label="Script">
              <Textarea rows={14} spellCheck={false} aria-label="Code JavaScript" className="font-mono text-xs leading-relaxed" value={d.script} maxLength={8000} onChange={(e) => set('script', e.target.value)} />
              <div className="rounded-lg bg-elevated/60 p-3 text-xs text-muted ring-1 ring-line-soft">
                <p className="mb-1 font-medium text-fg">API disponible (code asynchrone, <code className="font-mono">await</code> autorisé)</p>
                <ul className="space-y-0.5 font-mono">
                  <li>ctx.user · ctx.options · ctx.guild · ctx.channelId</li>
                  <li>await reply(texte)</li>
                  <li>await send(salonId, texte) · await dm(texte)</li>
                  <li>await addRole(roleId) · await removeRole(roleId)</li>
                  <li>await getMember(userId)</li>
                </ul>
                <p className="mt-2">Exécuté isolé, sans réseau ni fichiers, 3 s de calcul et 15 appels maximum. Une valeur texte retournée sert de réponse. L’isolation est un garde-fou, pas une garantie absolue : ne donnez « command.script » qu’à des administrateurs de confiance.</p>
              </div>
            </section>
          )}
        </div>

        <section className="space-y-3" aria-label="Accès">
          <Field label="Réservée aux rôles" hint="Aucun choix = tout le monde peut l’utiliser">
            <div className="flex flex-wrap gap-1.5">
              {roles.map((r) => {
                const on = d.allowedRoleIds.includes(r.id);
                return <button key={r.id} type="button" aria-pressed={on} onClick={() => set('allowedRoleIds', on ? d.allowedRoleIds.filter((x) => x !== r.id) : [...d.allowedRoleIds, r.id])} className={cn('rounded-md px-2 py-0.5 text-xs ring-1 ring-inset transition-colors', on ? 'bg-accent/15 text-fg ring-accent/50' : 'bg-elevated text-muted ring-line hover:text-fg')}>{r.name}</button>;
              })}
            </div>
          </Field>
          <Field label="Délai entre deux utilisations (secondes)" hint="Par membre. 0 = aucun délai."><Input type="number" min={0} max={86400} className="w-32" value={d.cooldownSeconds} onChange={(e) => set('cooldownSeconds', Math.max(0, Math.min(86400, Number(e.target.value) || 0)))} /></Field>
          <ToggleRow title="Réponse privée" description="Seul l’auteur voit la réponse." checked={d.ephemeral} onChange={(v) => set('ephemeral', v)} />
          <ToggleRow title="Commande active" description="Désactivée, elle disparaît de Discord." checked={d.enabled} onChange={(v) => set('enabled', v)} />
        </section>
      </fieldset>
    </FormSheet>
  );
}
