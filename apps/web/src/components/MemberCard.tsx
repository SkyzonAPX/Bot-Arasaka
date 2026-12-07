import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/format';
import type { MemberProfile } from '@/lib/types';

export function MemberCard({ profile, roleNames }: { profile: MemberProfile; roleNames: Record<string, string> }) {
  const name = profile.displayName ?? profile.username;
  return (
    <section className="overflow-hidden rounded-lg border border-line bg-surface">
      <div className="h-24 bg-elevated bg-cover bg-center" style={profile.banner ? { backgroundImage: `url(${profile.banner})` } : undefined} aria-hidden />
      <div className="flex flex-wrap items-end gap-4 px-5 pb-5">
        {profile.avatar ? <img src={profile.avatar} alt="" className="-mt-8 h-16 w-16 rounded-full border-4 border-surface" /> : <div className="-mt-8 h-16 w-16 rounded-full border-4 border-surface bg-elevated" aria-hidden />}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold">{name}</h1>
          <p className="font-mono text-xs text-muted">{profile.userId}</p>
        </div>
        <div className="flex gap-2">
          {profile.isBot && <Badge>Bot</Badge>}
          {profile.banned && <Badge tone="danger">Banni</Badge>}
          {!profile.present && !profile.banned && <Badge tone="warning">A quitté le serveur</Badge>}
          {profile.timeoutUntil && new Date(profile.timeoutUntil) > new Date() && <Badge tone="warning">Exclu jusqu’au {formatDate(profile.timeoutUntil)}</Badge>}
        </div>
      </div>
      <dl className="grid gap-4 border-t border-line px-5 py-4 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-muted">Arrivée</dt><dd>{formatDate(profile.joinedAt)}</dd></div>
        <div><dt className="text-xs text-muted">Compte créé</dt><dd>{formatDate(profile.accountCreatedAt)}</dd></div>
        <div><dt className="text-xs text-muted">Avertissements actifs</dt><dd>{profile.activeWarns ?? 'Non autorisé'}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-2 border-t border-line px-5 py-4">
        {profile.roleIds.length === 0 ? <span className="text-sm text-muted">Aucun rôle</span> : profile.roleIds.map((id) => <Badge key={id}>{roleNames[id] ?? id}</Badge>)}
      </div>
    </section>
  );
}
