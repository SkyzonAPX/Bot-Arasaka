'use client';

import { toast } from 'sonner';
import { TagEditor } from '@/components/TagEditor';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { MemberProfile } from '@/lib/types';

/** Informations d'identité et édition des données internes (catégorie, confiance, surveillance, étiquettes). */
export function Info({ profile, can, onChange }: { profile: MemberProfile; can: (p: string) => boolean; onChange: () => void }) {
  const canProfile = can('member.profile');
  const send = async (path: string, body: unknown) => {
    try {
      await apiFetch(`/api/v1/members/${profile.userId}/${path}`, { method: 'PUT', body });
      toast.success('Enregistré.');
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Modification impossible.');
    }
  };
  const ask = (label: string) => window.prompt(label)?.trim() || null;
  const sel = 'h-9 rounded-md border border-line bg-surface px-3 text-sm';
  return (
    <div className="space-y-5">
      <dl className="grid gap-4 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-muted">Nom d’utilisateur</dt><dd>{profile.username}</dd></div>
        <div><dt className="text-xs text-muted">Pseudonyme sur le serveur</dt><dd>{profile.nickname ?? '—'}</dd></div>
        <div><dt className="text-xs text-muted">Identifiant</dt><dd className="font-mono text-xs">{profile.userId}</dd></div>
        <div><dt className="text-xs text-muted">Arrivée</dt><dd>{formatDate(profile.joinedAt)}</dd></div>
        <div><dt className="text-xs text-muted">Compte créé</dt><dd>{formatDate(profile.accountCreatedAt)}</dd></div>
        <div><dt className="text-xs text-muted">Départ</dt><dd>{formatDate(profile.leftAt)}</dd></div>
      </dl>
      {profile.tags && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Étiquettes</h3>
          <TagEditor userId={profile.userId} tags={profile.tags} canEdit={can('member.tags')} onChange={onChange} />
        </section>
      )}
      {canProfile && (
        <section className="grid gap-4 rounded-lg border border-line bg-surface p-4 sm:grid-cols-3">
          <label className="space-y-1 text-xs text-muted">Catégorie
            <input className={`${sel} w-full`} aria-label="Catégorie" defaultValue={profile.category ?? ''} maxLength={40} onBlur={(e) => e.target.value !== (profile.category ?? '') && void send('category', { category: e.target.value.trim() || null })} />
          </label>
          <label className="space-y-1 text-xs text-muted">Niveau de confiance
            <select className={`${sel} w-full`} aria-label="Niveau de confiance" value={profile.trustLevel ?? 0} onChange={(e) => { const reason = ask('Motif du changement de niveau de confiance :'); if (reason) void send('trust', { level: Number(e.target.value), reason }); }}>
              {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted">Surveillance
            <select className={`${sel} w-full`} aria-label="Surveillance" value={profile.watchStatus ?? 'none'} onChange={(e) => { const reason = ask('Motif du changement de surveillance :'); if (reason) void send('watch', { status: e.target.value, reason }); }}>
              <option value="none">Aucune</option><option value="watch">À surveiller</option><option value="restricted">Restreint</option>
            </select>
          </label>
          <p className="text-xs text-muted sm:col-span-3">Ces informations internes ne sont jamais visibles du membre. Chaque modification est tracée dans l’audit.</p>
        </section>
      )}
      {profile.nicknameHistory && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Historique des pseudonymes</h3>
          {profile.nicknameHistory.length === 0 ? <p className="text-sm text-muted">Aucun changement observé.</p> : (
            <ul className="space-y-1 text-sm">{profile.nicknameHistory.map((n) => <li key={n.id}>{formatDate(n.at)} — {n.oldNick ?? 'aucun'} → {n.newNick ?? 'aucun'}</li>)}</ul>
          )}
        </section>
      )}
    </div>
  );
}
