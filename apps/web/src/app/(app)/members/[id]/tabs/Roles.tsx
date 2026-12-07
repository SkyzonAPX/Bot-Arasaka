'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Effective { role: string | null; grants: string[]; highestDiscordRole: { id: string; name: string; position: number } | null }

/** Rôles Discord, droits effectifs au tableau de bord, historique et remplacement groupé. */
export function Roles({ userId, roleIds, roleNames, can, onChange }: { userId: string; roleIds: string[]; roleNames: Record<string, string>; can: (p: string) => boolean; onChange: () => void }) {
  const { data: eff } = useApi<Effective>(`/api/v1/members/${userId}/permissions`);
  const { data: hist } = useApi<{ items: { id: string; roleId: string; kind: string; at: string }[] }>(can('activity.read') ? `/api/v1/members/${userId}/roles-history` : null);
  const { data: all } = useApi<{ roles: { id: string; name: string; managed: boolean }[] }>(can('member.role') ? '/api/v1/discord/roles' : null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [reason, setReason] = useState('');
  const current = draft ?? roleIds;
  const toggle = (id: string) => setDraft(current.includes(id) ? current.filter((r) => r !== id) : [...current, id]);
  const diffAdded = current.filter((r) => !roleIds.includes(r));
  const diffRemoved = roleIds.filter((r) => !current.includes(r));
  const apply = async () => {
    try {
      await apiFetch(`/api/v1/members/${userId}/roles`, { method: 'PUT', body: { roleIds: current, reason } });
      toast.success('Rôles mis à jour.');
      setDraft(null); setReason(''); onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Modification impossible.');
    }
  };
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Rôles Discord</h3>
        <div className="flex flex-wrap gap-2">{roleIds.length === 0 ? <span className="text-sm text-muted">Aucun rôle.</span> : roleIds.map((r) => <Badge key={r}>{roleNames[r] ?? r}</Badge>)}</div>
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-medium">Permissions effectives</h3>
        {!eff ? <Skeleton className="h-12 w-full" /> : (
          <div className="space-y-2 text-sm">
            <p>Rôle interne : <strong>{eff.role ?? 'aucun accès'}</strong>{eff.highestDiscordRole && <> · Rôle Discord le plus haut : <strong>{eff.highestDiscordRole.name}</strong> (position {eff.highestDiscordRole.position})</>}</p>
            <div className="flex flex-wrap gap-1">{eff.grants.map((g) => <Badge key={g}>{g}</Badge>)}</div>
          </div>
        )}
      </section>
      {can('member.role') && all && (
        <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
          <h3 className="text-sm font-medium">Remplacer les rôles</h3>
          <div className="flex flex-wrap gap-2">
            {all.roles.filter((r) => !r.managed).map((r) => (
              <label key={r.id} className="flex items-center gap-1 rounded border border-line px-2 py-1 text-xs"><input type="checkbox" checked={current.includes(r.id)} onChange={() => toggle(r.id)} />{r.name}</label>
            ))}
          </div>
          {(diffAdded.length > 0 || diffRemoved.length > 0) && (
            <div className="space-y-2 text-sm">
              <p>Conséquence : <strong>+{diffAdded.length}</strong> rôle(s) ajouté(s), <strong>−{diffRemoved.length}</strong> retiré(s). Chaque modification est vérifiée contre la hiérarchie et tracée.</p>
              <Input aria-label="Motif" placeholder="Motif (obligatoire)" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex gap-2"><Button variant="primary" disabled={!reason.trim()} onClick={() => void apply()}>Confirmer le remplacement</Button><Button variant="ghost" onClick={() => setDraft(null)}>Annuler</Button></div>
            </div>
          )}
        </section>
      )}
      {hist && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Historique observé</h3>
          {hist.items.length === 0 ? <p className="text-sm text-muted">Aucun changement observé.</p> : <ul className="space-y-1 text-sm">{hist.items.map((h) => <li key={h.id}>{formatDate(h.at)} — {h.kind === 'add' ? 'ajouté' : 'retiré'} : {roleNames[h.roleId] ?? h.roleId}</li>)}</ul>}
        </section>
      )}
    </div>
  );
}
