'use client';

import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';

/** Sauvegarde et restauration de la configuration : export JSON, import avec aperçu des modules modifiés avant application. */
export function ConfigBackup({ canExport, canImport, onImported }: { canExport: boolean; canImport: boolean; onImported: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ bundle: unknown; changed: string[]; unchanged: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const download = async () => {
    try {
      const res = await fetch('/api/v1/config/export', { credentials: 'include' });
      if (!res.ok) throw new Error('Export refusé.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = 'arasaka-config.json';
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success('Sauvegarde téléchargée.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export impossible.');
    }
  };

  const preview = async (file: File) => {
    try {
      const bundle: unknown = JSON.parse(await file.text());
      const res = await apiFetch<{ changed: string[]; unchanged: string[] }>('/api/v1/config/import', { method: 'POST', body: { bundle, dryRun: true } });
      setPending({ bundle, ...res });
    } catch (e) {
      toast.error(e instanceof SyntaxError ? 'Ce fichier n’est pas un JSON valide.' : e instanceof Error ? e.message : 'Import impossible.');
    } finally {
      if (input.current) input.current.value = '';
    }
  };

  const apply = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await apiFetch('/api/v1/config/import', { method: 'POST', body: { bundle: pending.bundle } });
      toast.success('Configuration restaurée.');
      setPending(null);
      onImported();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <div>
        <h2 className="font-display text-[15px] font-medium">Sauvegarde de la configuration</h2>
        <p className="text-xs text-muted">Exporte tous les réglages (aucun secret : uniquement des réglages et des identifiants Discord). L’import affiche d’abord ce qui changerait ; rien n’est modifié si un module est invalide.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {canExport && <Button onClick={() => void download()}><Download className="h-4 w-4" aria-hidden />Exporter</Button>}
        {canImport && (
          <>
            <input ref={input} type="file" accept="application/json,.json" aria-label="Fichier de sauvegarde" className="sr-only" onChange={(e) => e.target.files?.[0] && void preview(e.target.files[0])} />
            <Button onClick={() => input.current?.click()}><Upload className="h-4 w-4" aria-hidden />Importer…</Button>
          </>
        )}
      </div>
      {pending && (
        <div role="status" className="space-y-2 rounded-md border border-line p-3 text-sm">
          {pending.changed.length === 0 ? (
            <p className="text-muted">Cette sauvegarde est identique à la configuration actuelle.</p>
          ) : (
            <p>Modules qui seront remplacés : <strong>{pending.changed.join(', ')}</strong>.</p>
          )}
          <div className="flex gap-2">
            {pending.changed.length > 0 && <Button variant="primary" disabled={busy} onClick={() => void apply()}>Appliquer</Button>}
            <Button variant="ghost" onClick={() => setPending(null)}>Annuler</Button>
          </div>
        </div>
      )}
    </div>
  );
}
