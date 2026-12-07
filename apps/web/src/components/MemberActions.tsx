'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { parseDurationInput } from '@/lib/format';

type ActionKey = 'warn' | 'timeout' | 'untimeout' | 'kick' | 'ban' | 'unban' | 'note' | 'dm';

interface ActionDef {
  key: ActionKey;
  label: string;
  permission: string;
  danger?: boolean;
  field: 'reason' | 'content';
  duration?: 'required' | 'optional';
  /** Visible uniquement selon l'état du membre. */
  when?: 'present' | 'banned' | 'timeout';
}

const ACTIONS: ActionDef[] = [
  { key: 'warn', label: 'Avertir', permission: 'member.warn', field: 'reason', when: 'present' },
  { key: 'timeout', label: 'Exclure', permission: 'member.timeout', field: 'reason', duration: 'required', when: 'present' },
  { key: 'untimeout', label: 'Lever l’exclusion', permission: 'member.timeout', field: 'reason', when: 'timeout' },
  { key: 'kick', label: 'Expulser', permission: 'member.kick', danger: true, field: 'reason', when: 'present' },
  { key: 'ban', label: 'Bannir', permission: 'member.ban', danger: true, field: 'reason', duration: 'optional' },
  { key: 'unban', label: 'Débannir', permission: 'member.unban', field: 'reason', when: 'banned' },
  { key: 'note', label: 'Ajouter une note', permission: 'member.note', field: 'content' },
  { key: 'dm', label: 'Message privé', permission: 'member.dm', field: 'content', when: 'present' },
];

export interface MemberActionsProps {
  userId: string;
  present: boolean;
  banned: boolean;
  timedOut: boolean;
  can: (permission: string) => boolean;
  onDone: () => void;
}

/** Actions rapides : un bouton n'apparaît que si l'utilisateur détient la permission (le serveur revérifie toujours). */
export function MemberActions({ userId, present, banned, timedOut, can, onDone }: MemberActionsProps) {
  const [active, setActive] = useState<ActionDef | null>(null);
  const [text, setText] = useState('');
  const [duration, setDuration] = useState('');
  const [busy, setBusy] = useState(false);

  const visible = ACTIONS.filter((a) => {
    if (!can(a.permission)) return false;
    if (a.when === 'present') return present;
    if (a.when === 'banned') return banned;
    if (a.when === 'timeout') return present && timedOut;
    return true;
  });
  if (visible.length === 0) return <p className="text-sm text-muted">Aucune action disponible avec vos permissions.</p>;

  async function submit() {
    if (!active) return;
    const body: Record<string, unknown> = { [active.field]: text };
    if (active.duration) {
      const ms = duration.trim() ? parseDurationInput(duration) : null;
      if (duration.trim() && ms === null) return void toast.error('Durée invalide. Exemples : 30m, 2h, 7d.');
      if (active.duration === 'required' && ms === null) return void toast.error('Une durée est obligatoire.');
      if (ms !== null) body.durationMs = ms;
    }
    setBusy(true);
    try {
      await apiFetch(`/api/v1/members/${userId}/${active.key}`, { method: 'POST', body });
      toast.success('Action effectuée.');
      setActive(null);
      setText('');
      setDuration('');
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Action impossible.');
    } finally {
      setBusy(false);
    }
  }

  const needsText = active ? active.key !== 'untimeout' && active.key !== 'unban' : false;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {visible.map((a) => (
          <Button key={a.key} size="sm" variant={a.danger ? 'danger' : 'secondary'} onClick={() => setActive(a)}>
            {a.label}
          </Button>
        ))}
      </div>
      <Dialog open={active !== null} onOpenChange={(open) => !open && setActive(null)}>
        <DialogContent>
          <DialogTitle className="text-base font-semibold">{active?.label}</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted">
            {active?.field === 'content' ? 'Saisissez le contenu.' : 'Le motif est conservé dans l’historique des sanctions.'}
          </DialogDescription>
          <div className="mt-4 space-y-3">
            {needsText && (
              <textarea
                aria-label={active?.field === 'content' ? 'Contenu' : 'Motif'}
                className="min-h-24 w-full rounded-md border border-line bg-surface p-3 text-sm"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={active?.field === 'content' ? 2000 : 512}
              />
            )}
            {active?.duration && (
              <Input aria-label="Durée" placeholder={active.duration === 'optional' ? 'Durée (vide : définitif) — ex. 7d' : 'Durée — ex. 30m, 2h, 7d'} value={duration} onChange={(e) => setDuration(e.target.value)} />
            )}
          </div>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setActive(null)} disabled={busy}>
              Annuler
            </Button>
            <Button variant={active?.danger ? 'danger' : 'primary'} disabled={busy || (needsText && !text.trim())} onClick={() => void submit()}>
              {busy ? 'En cours…' : 'Confirmer'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
