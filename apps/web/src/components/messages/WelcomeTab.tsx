'use client';

import { DoorOpen, HandHeart } from 'lucide-react';
import { useRef, useState, type ComponentType } from 'react';
import { ChannelSelect, TabIntro, runAction, useTextChannels } from '@/components/messages/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

interface Auto { enabled: boolean; channelId: string | null; message: string; asEmbed: boolean }
interface Cfg { messages: { welcome: Auto; leave: Auto } }

const VARIABLES: readonly (readonly [string, string])[] = [['{user}', 'mention'], ['{username}', 'pseudo'], ['{server}', 'serveur'], ['{memberCount}', 'nb de membres']];
const SAMPLE: Record<string, string> = { '{user}': '@Alex', '{username}': 'Alex', '{server}': 'Arasaka', '{memberCount}': '1 234' };
const render = (t: string) => t.replace(/\{(user|username|server|memberCount)\}/g, (m) => SAMPLE[m] ?? m);

function AutoCard({ title, description, icon: Icon, value, onSave }: { title: string; description: string; icon: ComponentType<{ className?: string }>; value: Auto; onSave: (a: Auto) => Promise<boolean> }) {
  const { channels } = useTextChannels();
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(value);

  function insert(variable: string) {
    const el = area.current;
    const at = el?.selectionStart ?? draft.message.length;
    const end = el?.selectionEnd ?? at;
    setDraft((d) => ({ ...d, message: (d.message.slice(0, at) + variable + d.message.slice(end)).slice(0, 1500) }));
    requestAnimationFrame(() => el?.focus());
  }

  return (
    <section className={cn('flex flex-col gap-4 rounded-xl border bg-surface p-4 transition-colors', draft.enabled ? 'border-line' : 'border-line-soft')} aria-label={title}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-muted ring-1 ring-line"><Icon className="h-[18px] w-[18px]" /></span>
          <div className="min-w-0">
            <p className="text-sm font-medium">{title}</p>
            <p className="text-xs text-muted">{description}</p>
          </div>
        </div>
        <Switch label={`Activer : ${title}`} checked={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} />
      </div>

      <div className={cn('space-y-4', !draft.enabled && 'opacity-60')}>
        <label className="block text-[13px]"><span className="font-medium">Salon</span><span className="mt-1.5 block"><ChannelSelect allowNone value={draft.channelId ?? ''} onChange={(v) => setDraft({ ...draft, channelId: v || null })} channels={channels} /></span></label>
        <div className="space-y-1.5">
          <label htmlFor={`msg-${title}`} className="text-[13px] font-medium">Message</label>
          <Textarea id={`msg-${title}`} ref={area} rows={3} maxLength={1500} value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted">Insérer :</span>
            {VARIABLES.map(([v, label]) => <button key={v} type="button" title={label} onClick={() => insert(v)} className="rounded-md bg-elevated px-2 py-0.5 font-mono text-xs ring-1 ring-inset ring-line transition-colors hover:bg-hover">{v}</button>)}
          </div>
        </div>
        <label className="flex items-center gap-2.5 text-[13px]"><Switch label="Envoyer sous forme d’embed" checked={draft.asEmbed} onChange={(v) => setDraft({ ...draft, asEmbed: v })} />Envoyer sous forme d’embed</label>
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted">Aperçu</p>
          <div className="rounded-lg border border-line bg-bg p-3 text-[13px]">
            {draft.message.trim() === '' ? <span className="text-faint">Aucun texte.</span> : draft.asEmbed ? <div className="border-l-4 border-accent pl-3">{render(draft.message)}</div> : <p>{render(draft.message)}</p>}
          </div>
        </div>
      </div>

      <div className="mt-auto flex items-center justify-end gap-2 border-t border-line-soft pt-3">
        {dirty && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(value)}>Annuler</Button>}
        <Button size="sm" variant="primary" disabled={!dirty || busy} onClick={() => { setBusy(true); void onSave(draft).finally(() => setBusy(false)); }}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
      </div>
    </section>
  );
}

export function WelcomeTab() {
  const { data: cfg, mutate } = useApi<Cfg>('/api/v1/config');
  const save = (kind: 'welcome' | 'leave') => (a: Auto) => runAction(apiFetch('/api/v1/config/messages', { method: 'PUT', body: { [kind]: a } }), 'Configuration enregistrée.', [mutate]);
  return (
    <div className="space-y-4">
      <TabIntro title="Bienvenue et départ" description="Messages envoyés automatiquement quand un membre arrive ou quitte le serveur." />
      {!cfg ? (
        <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-96 rounded-xl" />)}</div>
      ) : (
        <div className="grid items-stretch gap-4 lg:grid-cols-2">
          <AutoCard key={JSON.stringify(cfg.messages.welcome)} title="Message de bienvenue" description="À l’arrivée d’un membre." icon={HandHeart} value={cfg.messages.welcome} onSave={save('welcome')} />
          <AutoCard key={JSON.stringify(cfg.messages.leave)} title="Message de départ" description="Quand un membre quitte le serveur." icon={DoorOpen} value={cfg.messages.leave} onSave={save('leave')} />
        </div>
      )}
    </div>
  );
}
