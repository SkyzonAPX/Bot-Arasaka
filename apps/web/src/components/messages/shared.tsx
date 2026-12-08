'use client';

import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { useApi } from '@/lib/hooks';

export interface Channel { id: string; name: string; type: string }

/** Salons textuels du serveur + résolution d'un identifiant en nom. */
export function useTextChannels() {
  const { data } = useApi<{ channels: Channel[] }>('/api/v1/channels');
  const channels = data?.channels.filter((c) => c.type === 'text') ?? [];
  return { channels, name: (id: string) => channels.find((c) => c.id === id)?.name ?? id };
}

/** Exécute une action API avec toasts de succès/erreur, puis rafraîchit les données. Renvoie true si elle a réussi. */
export async function runAction(p: Promise<unknown>, ok: string, refresh: (() => Promise<unknown>)[] = []): Promise<boolean> {
  try {
    await p;
    toast.success(ok);
    await Promise.all(refresh.map((r) => r()));
    return true;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Action impossible.');
    return false;
  }
}

export function ChannelSelect({ value, onChange, channels, allowNone, required }: { value: string; onChange: (v: string) => void; channels: Channel[]; allowNone?: boolean; required?: boolean }) {
  return (
    <Select className="w-full" value={value} required={required} onChange={(e) => onChange(e.target.value)}>
      <option value="">{allowNone ? 'Aucun' : 'Choisir un salon…'}</option>
      {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
    </Select>
  );
}

/** Panneau latéral de création : titre, description, corps défilant, pied avec actions. */
export function FormSheet({ open, onOpenChange, title, description, children, submitLabel, busyLabel = 'Publication…', busy, canSubmit, onSubmit }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description: string; children: ReactNode;
  submitLabel: string; busyLabel?: string; busy: boolean; canSubmit: boolean; onSubmit: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SheetContent className="max-w-xl">
        <form className="flex h-full flex-col" onSubmit={(e) => { e.preventDefault(); if (canSubmit && !busy) onSubmit(); }}>
          <div className="border-b border-line-soft px-6 pb-4 pt-5 pr-12">
            <DialogTitle className="font-display text-lg font-semibold tracking-tight">{title}</DialogTitle>
            <DialogDescription className="mt-1 text-[13px] text-muted">{description}</DialogDescription>
          </div>
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">{children}</div>
          <div className="flex justify-end gap-2 border-t border-line-soft px-6 py-4">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={!canSubmit || busy}>{busy ? busyLabel : submitLabel}</Button>
          </div>
        </form>
      </SheetContent>
    </Dialog>
  );
}

/** En-tête d'un onglet : titre, explication, action principale à droite. */
export function TabIntro({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-base font-semibold tracking-tight">{title}</h2>
        <p className="mt-0.5 max-w-2xl text-[13px] text-muted">{description}</p>
      </div>
      {action}
    </div>
  );
}
