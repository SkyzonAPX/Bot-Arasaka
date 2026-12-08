'use client';

import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { AccessRoleSelect } from '@/components/AccessRoleSelect';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { UserChip } from '@/components/UserChip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { useApi, useRoleNames } from '@/lib/hooks';
import { useIdentities } from '@/lib/identities';
import { ROLE_LABELS, assignableRoles } from '@/lib/roles';

interface Entry { id: string; userId: string; roleName: string; createdAt: string }
interface Mapping { id: string; discordRoleId: string; roleName: string }
interface AccessData { entries: Entry[]; mappings: Mapping[]; ownerIds: string[] }

export default function AccessPage() {
  const { me } = useAuth();
  const { data, isLoading, mutate } = useApi<AccessData>('/api/v1/access');
  const roleNames = useRoleNames();
  const identities = useIdentities([...(data?.entries.map((e) => e.userId) ?? []), ...(data?.ownerIds ?? [])]);
  const choices = assignableRoles(me.role);
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<string>(choices[choices.length - 1] ?? 'READER');
  const [mapRole, setMapRole] = useState('');
  const [mapInternal, setMapInternal] = useState<string>(choices[choices.length - 1] ?? 'READER');
  const [removing, setRemoving] = useState<Entry | null>(null);

  async function run(promise: Promise<unknown>, ok: string) {
    try {
      await promise;
      toast.success(ok);
      await mutate();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Action impossible.');
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader title="Accès au tableau de bord" description="Les rôles internes sont indépendants des rôles Discord. Vous ne pouvez attribuer que des rôles strictement inférieurs au vôtre." />

      <section className="space-y-3" aria-label="Accès individuels">
        <h2 className="font-display text-[15px] font-medium">Accès individuels</h2>
        <div className="flex flex-wrap gap-2">
          <Input className="max-w-xs" placeholder="Identifiant Discord" aria-label="Identifiant Discord" value={userId} onChange={(e) => setUserId(e.target.value)} />
          <AccessRoleSelect myRole={me.role} value={role} onChange={setRole} />
          <Button variant="primary" disabled={!userId.trim() || choices.length === 0} onClick={() => void run(apiFetch(`/api/v1/access/users/${userId.trim()}`, { method: 'PUT', body: { role } }), 'Accès accordé.').then(() => setUserId(''))}>Accorder</Button>
        </div>
        <DataTable
          rows={data?.entries}
          loading={isLoading}
          rowKey={(e) => e.id}
          empty={{ icon: KeyRound, title: 'Aucun accès individuel', description: 'Les propriétaires déclarés dans OWNER_DISCORD_IDS sont Super Administrateurs.' }}
          columns={[
            { key: 'user', header: 'Utilisateur', cell: (e) => <UserChip id={e.userId} identity={identities[e.userId]} link /> },
            { key: 'role', header: 'Rôle', cell: (e) => <Badge tone="accent">{ROLE_LABELS[e.roleName] ?? e.roleName}</Badge> },
            { key: 'date', header: 'Depuis', cell: (e) => <span className="text-muted">{formatDate(e.createdAt)}</span> },
            { key: 'act', header: '', cell: (e) => <Button size="sm" variant="ghost" onClick={() => setRemoving(e)}>Retirer</Button> },
          ]}
        />
        {data && data.ownerIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
            <span>Propriétaires (variable d’environnement) :</span>
            {data.ownerIds.map((id) => <UserChip key={id} id={id} identity={identities[id]} link />)}
          </div>
        )}
      </section>

      <section className="space-y-3" aria-label="Correspondance des rôles Discord">
        <h2 className="font-display text-[15px] font-medium">Rôles Discord → rôle interne</h2>
        <div className="flex flex-wrap gap-2">
          <Input className="max-w-xs" placeholder="Identifiant du rôle Discord" aria-label="Rôle Discord" value={mapRole} onChange={(e) => setMapRole(e.target.value)} />
          <AccessRoleSelect myRole={me.role} value={mapInternal} onChange={setMapInternal} />
          <Button variant="primary" disabled={!mapRole.trim() || choices.length === 0} onClick={() => void run(apiFetch(`/api/v1/access/mappings/${mapRole.trim()}`, { method: 'PUT', body: { role: mapInternal } }), 'Correspondance enregistrée.').then(() => setMapRole(''))}>Associer</Button>
        </div>
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line">
          {(data?.mappings ?? []).length === 0 && <li className="px-4 py-3 text-sm text-muted">Aucune correspondance.</li>}
          {(data?.mappings ?? []).map((m) => (
            <li key={m.id} className="flex items-center justify-between px-4 py-2 text-sm">
              <span>{roleNames[m.discordRoleId] ?? m.discordRoleId} <span className="text-muted">→</span> {ROLE_LABELS[m.roleName] ?? m.roleName}</span>
              <Button size="sm" variant="ghost" onClick={() => void run(apiFetch(`/api/v1/access/mappings/${m.discordRoleId}`, { method: 'DELETE' }), 'Correspondance retirée.')}>Retirer</Button>
            </li>
          ))}
        </ul>
      </section>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Retirer l’accès"
        description={`L’utilisateur ${removing?.userId ?? ''} perdra immédiatement l’accès au tableau de bord.`}
        confirmLabel="Retirer l’accès"
        destructive
        requireText={removing?.userId}
        onConfirm={async () => {
          if (!removing) return;
          await apiFetch(`/api/v1/access/users/${removing.userId}`, { method: 'DELETE' });
          toast.success('Accès retiré.');
          await mutate();
        }}
      />
    </div>
  );
}
