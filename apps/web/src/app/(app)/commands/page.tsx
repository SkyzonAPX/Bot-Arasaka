'use client';

import { AlertTriangle, Code2, ListChecks, Pencil, Plus, Terminal, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { CommandEditor } from '@/components/commands/CommandEditor';
import type { CustomCommand } from '@/components/commands/types';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { runAction } from '@/components/messages/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface SaveResult { command: CustomCommand; synced: boolean; syncError?: string }

export default function CommandsPage() {
  const { can } = useAuth();
  const { data, mutate, error } = useApi<{ items: CustomCommand[] }>('/api/v1/custom-commands');
  const [editor, setEditor] = useState<{ command: CustomCommand | null } | null>(null);
  const [toDelete, setToDelete] = useState<CustomCommand | null>(null);
  const canScript = can('command.script');
  const items = data?.items;

  async function toggle(c: CustomCommand, enabled: boolean) {
    try {
      const r = await apiFetch<SaveResult>(`/api/v1/custom-commands/${c.id}`, { method: 'PATCH', body: { enabled } });
      if (!r.synced) toast.warning(r.syncError ?? 'Publication Discord en échec.');
      await mutate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Action impossible.');
    }
  }

  const add = <Button variant="primary" onClick={() => setEditor({ command: null })}><Plus className="h-4 w-4" aria-hidden />Nouvelle commande</Button>;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Commandes personnalisées"
        description="Créez vos propres commandes slash : une suite d’actions simples (réponse, message, rôle…) ou un script JavaScript. Elles sont publiées automatiquement sur Discord."
        actions={add}
      />
      {error && <p role="alert" className="text-sm text-danger">{error.message}</p>}

      {!items ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon={Terminal} title="Aucune commande personnalisée" description="Créez par exemple /regles, /de ou /role-jeux en quelques clics." action={add} />
      ) : (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line bg-surface">
          {items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-muted ring-1 ring-line">
                {c.kind === 'script' ? <Code2 className="h-[18px] w-[18px]" aria-hidden /> : <ListChecks className="h-[18px] w-[18px]" aria-hidden />}
              </span>
              <button type="button" onClick={() => setEditor({ command: c })} className="min-w-0 flex-1 text-left">
                <span className="flex items-center gap-2">
                  <span className="font-mono text-[13px] font-medium hover:underline">/{c.name}</span>
                  {c.kind === 'script' && <Badge tone="warning">JavaScript</Badge>}
                  {c.ephemeral && <Badge>Privée</Badge>}
                  {c.allowedRoleIds.length > 0 && <Badge tone="info">{c.allowedRoleIds.length} rôle(s)</Badge>}
                </span>
                <span className="block truncate text-xs text-muted">{c.description}</span>
                {c.lastError && <span className="mt-0.5 flex items-center gap-1 text-xs text-danger"><AlertTriangle className="h-3 w-3" aria-hidden />Dernière erreur : {c.lastError}</span>}
              </button>
              <span className="hidden text-right text-xs text-muted tabular sm:block">
                {c.useCount} utilisation{c.useCount > 1 ? 's' : ''}
                {c.lastUsedAt && <span className="block">{formatDate(c.lastUsedAt)}</span>}
              </span>
              <Switch label={`Activer /${c.name}`} checked={c.enabled} onChange={(v) => void toggle(c, v)} />
              <span className="flex items-center gap-0.5">
                <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Modifier /${c.name}`} onClick={() => setEditor({ command: c })}><Pencil className="h-4 w-4" aria-hidden /></Button>
                <Button size="icon" variant="ghost" className="h-8 w-8 text-danger hover:text-danger" aria-label={`Supprimer /${c.name}`} onClick={() => setToDelete(c)}><Trash2 className="h-4 w-4" aria-hidden /></Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <CommandEditor command={editor?.command ?? null} open={editor !== null} onOpenChange={(o) => !o && setEditor(null)} onSaved={() => mutate()} canScript={canScript} />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Supprimer /${toDelete?.name ?? ''} ?`}
        description="La commande disparaît de Discord. Action irréversible, tracée dans le journal d’audit."
        confirmLabel="Supprimer"
        destructive
        onConfirm={async () => { if (toDelete && (await runAction(apiFetch(`/api/v1/custom-commands/${toDelete.id}`, { method: 'DELETE' }), 'Commande supprimée.', [mutate]))) setToDelete(null); }}
      />
    </div>
  );
}
