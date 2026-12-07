'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';

interface Preview {
  token: string;
  preview: { targetId: string; username: string | null; allowed: boolean; problem?: string }[];
}
interface Result {
  succeeded: number;
  failed: number;
  results: { targetId: string; ok: boolean; error?: string }[];
}

export interface BulkBarProps {
  selected: string[];
  can: (permission: string) => boolean;
  onClear: () => void;
  onDone: () => void;
}

/** Barre d'actions groupées : prévisualisation serveur, puis confirmation explicite (jeton à usage unique). */
export function BulkBar({ selected, can, onClear, onDone }: BulkBarProps) {
  const [reason, setReason] = useState('');
  const [action, setAction] = useState<'warn' | 'kick' | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  if (selected.length === 0) return null;

  async function prepare(next: 'warn' | 'kick') {
    try {
      const res = await apiFetch<Preview>('/api/v1/members/bulk/prepare', {
        method: 'POST',
        body: { action: next, targetIds: selected, params: { reason } },
      });
      setAction(next);
      setPreview(res);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Prévisualisation impossible.');
    }
  }

  const blocked = preview?.preview.filter((p) => !p.allowed) ?? [];
  return (
    <div role="region" aria-label="Actions groupées" className="flex flex-wrap items-center gap-3 rounded-lg border border-accent/40 bg-accent/10 px-4 py-3">
      <span className="text-sm font-medium">{selected.length} sélectionné(s)</span>
      <Input className="max-w-xs" placeholder="Motif (obligatoire)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Motif" />
      {can('member.warn') && (
        <Button size="sm" disabled={!reason.trim()} onClick={() => void prepare('warn')}>
          Avertir
        </Button>
      )}
      {can('member.kick') && (
        <Button size="sm" variant="danger" disabled={!reason.trim()} onClick={() => void prepare('kick')}>
          Expulser
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onClear}>
        Désélectionner
      </Button>
      <ConfirmDialog
        open={preview !== null}
        onOpenChange={(open) => !open && setPreview(null)}
        title={`Confirmer l’action groupée (${action === 'kick' ? 'expulsion' : 'avertissement'})`}
        description={`${(preview?.preview.length ?? 0) - blocked.length} membre(s) seront touchés${blocked.length ? ` ; ${blocked.length} refusé(s) par la hiérarchie` : ''}.`}
        confirmLabel="Exécuter"
        destructive={action === 'kick'}
        onConfirm={async () => {
          if (!preview) return;
          const res = await apiFetch<Result>('/api/v1/members/bulk/execute', { method: 'POST', body: { token: preview.token } });
          toast[res.failed ? 'warning' : 'success'](`${res.succeeded} réussi(s), ${res.failed} échec(s).`);
          setPreview(null);
          onClear();
          onDone();
        }}
      />
    </div>
  );
}
