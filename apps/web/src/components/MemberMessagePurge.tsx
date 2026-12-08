'use client';

import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { parseHumanDuration } from '@/lib/format';
import { cn } from '@/lib/utils';

const PRESETS: readonly (readonly [string, string])[] = [['30min', '30 min'], ['1h', '1 h'], ['6h', '6 h'], ['1j', '1 jour'], ['3j', '3 jours'], ['7j', '7 jours']];
const MAX_MS = 30 * 86_400_000;
const MIN_MS = 60_000;
interface Preview { matched: number; capped: boolean }

/** Supprime d'un coup les messages d'un membre sur une période : choix de la durée, décompte avant confirmation. */
export function MemberMessagePurge({ userId, onDone }: { userId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('1h');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const ms = parseHumanDuration(text);
  const valid = ms !== null && ms >= MIN_MS && ms <= MAX_MS;

  // Décompte en direct des messages concernés (aucune suppression à ce stade).
  useEffect(() => {
    if (!open || !valid) return void setPreview(null);
    let cancelled = false;
    const t = setTimeout(() => {
      apiFetch<{ matched: number; capped: boolean }>(`/api/v1/members/${userId}/messages/purge`, { method: 'POST', body: { durationMs: ms, dryRun: true } })
        .then((r) => !cancelled && setPreview(r))
        .catch(() => !cancelled && setPreview(null));
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [open, valid, ms, userId]);

  async function run() {
    if (!valid) return;
    setBusy(true);
    try {
      const r = await apiFetch<{ deleted: number; failed: number; capped: boolean }>(`/api/v1/members/${userId}/messages/purge`, { method: 'POST', body: { durationMs: ms } });
      if (r.failed > 0) toast.warning(`${r.deleted} message(s) supprimé(s), ${r.failed} en échec.`);
      else toast.success(`${r.deleted} message(s) supprimé(s).${r.capped ? ' Relancez pour supprimer la suite.' : ''}`);
      setOpen(false);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Suppression impossible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}><Trash2 className="h-4 w-4" aria-hidden />Supprimer ses derniers messages</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle className="font-display text-base font-semibold">Supprimer les derniers messages</DialogTitle>
          <DialogDescription className="mt-1 text-[13px] text-muted">Supprime sur Discord les messages de ce membre envoyés pendant la période choisie. Action irréversible.</DialogDescription>
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Durées prédéfinies">
              {PRESETS.map(([v, label]) => (
                <button key={v} type="button" aria-pressed={text === v} onClick={() => setText(v)} className={cn('rounded-md px-2.5 py-1 text-xs ring-1 ring-inset transition-colors', text === v ? 'bg-accent/15 text-fg ring-accent/50' : 'bg-elevated text-muted ring-line hover:text-fg')}>{label}</button>
              ))}
            </div>
            <label className="block text-[13px]">
              <span className="font-medium">Ou une durée personnalisée</span>
              <span className="mt-0.5 block text-xs text-muted">Exemples : 30min, 2h, 1j 30min, 7j (de 1 minute à 30 jours).</span>
              <Input className="mt-1.5" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!valid} />
            </label>
            <p className={cn('rounded-md bg-bg px-3 py-2 text-[13px]', !valid && 'text-danger')} aria-live="polite">
              {!valid ? 'Durée invalide.' : preview === null ? 'Décompte…' : preview.matched === 0 ? 'Aucun message conservé sur cette période.' : `${preview.matched} message(s) concerné(s)${preview.capped ? ' — 200 maximum par opération, relancez pour la suite.' : '.'}`}
            </p>
            <p className="text-xs text-muted">Seuls les messages conservés par la journalisation (contenu activé) peuvent être retrouvés et supprimés.</p>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>Annuler</Button>
            <Button variant="danger" onClick={() => void run()} disabled={busy || !valid || !preview || preview.matched === 0}>{busy ? 'Suppression…' : preview && preview.matched > 0 ? `Supprimer ${Math.min(preview.matched, 200)} message(s)` : 'Supprimer'}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
