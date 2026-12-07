import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/format';
import type { MemberProfile } from '@/lib/types';

const WATCH: Record<string, string> = { none: 'Aucune', watch: 'À surveiller', restricted: 'Restreint' };

/** Synthèse : état de modération et données internes (visibles du staff autorisé seulement). */
export function Overview({ profile }: { profile: MemberProfile }) {
  const ms = profile.moderationStatus;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Avertissements actifs" value={ms?.activeWarns ?? 'Non autorisé'} />
        <StatCard label="Messages observés" value={profile.messageCount ?? 'Non autorisé'} hint={profile.lastActivityAt ? `Dernière activité : ${formatDate(profile.lastActivityAt)}` : undefined} />
        <StatCard label="Interventions du staff" value={profile.staffInterventions ?? 'Non autorisé'} />
        <StatCard label="Présence" value={profile.presence ?? 'inconnue'} />
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        {ms?.timeoutUntil && new Date(ms.timeoutUntil) > new Date() && <Badge tone="warning">Exclu jusqu’au {formatDate(ms.timeoutUntil)}</Badge>}
        {ms?.banned && <Badge tone="danger">Banni</Badge>}
        {profile.tags?.map((t) => <Badge key={t} tone="accent">{t}</Badge>)}
      </div>
      {profile.category !== null || profile.trustLevel !== null ? (
        <dl className="grid gap-3 rounded-lg border border-line bg-surface p-4 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted">Catégorie</dt><dd>{profile.category ?? 'Aucune'}</dd></div>
          <div><dt className="text-xs text-muted">Niveau de confiance</dt><dd>{profile.trustLevel ?? 0} / 5</dd></div>
          <div><dt className="text-xs text-muted">Surveillance</dt><dd>{WATCH[profile.watchStatus ?? 'none']}</dd></div>
        </dl>
      ) : (
        <p className="text-xs text-muted">Les données internes (catégorie, confiance, surveillance) sont réservées aux responsables de la modération.</p>
      )}
    </div>
  );
}
