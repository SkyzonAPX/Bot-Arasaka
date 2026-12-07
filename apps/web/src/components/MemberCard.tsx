'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/tooltip';
import { formatDate } from '@/lib/format';
import type { MemberProfile } from '@/lib/types';

function tenure(joinedAt: string | null): string {
  if (!joinedAt) return '—';
  const days = Math.floor((Date.now() - new Date(joinedAt).getTime()) / 86_400_000);
  if (days < 1) return 'Aujourd’hui';
  if (days < 31) return `${days} j`;
  if (days < 365) return `${Math.floor(days / 30)} mois`;
  const y = Math.floor(days / 365);
  const m = Math.floor((days % 365) / 30);
  return `${y} an${y > 1 ? 's' : ''}${m ? ` ${m} mois` : ''}`;
}

function CopyId({ id }: { id: string }) {
  const [done, setDone] = useState(false);
  return (
    <Tooltip label="Copier l’identifiant">
      <button
        type="button"
        aria-label="Copier l’identifiant"
        onClick={() => void navigator.clipboard.writeText(id).then(() => { setDone(true); toast.success('Identifiant copié.'); setTimeout(() => setDone(false), 1500); })}
        className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-mono text-xs text-muted transition-colors hover:bg-hover hover:text-fg"
      >
        {id}{done ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
      </button>
    </Tooltip>
  );
}

export function MemberCard({ profile, roleNames }: { profile: MemberProfile; roleNames: Record<string, string> }) {
  const name = profile.displayName ?? profile.username;
  const timedOut = !!profile.timeoutUntil && new Date(profile.timeoutUntil) > new Date();
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface">
      <div
        className="h-28 bg-cover bg-center"
        style={profile.banner ? { backgroundImage: `url(${profile.banner})` } : { background: 'linear-gradient(115deg, #17171a 0%, #111113 55%, #1d1316 100%)' }}
        aria-hidden
      />
      <div className="flex flex-wrap items-end gap-4 px-5 pb-4">
        <Avatar src={profile.avatar} name={name} size="lg" className="-mt-9 h-20 w-20 rounded-2xl border-4 border-surface text-2xl" />
        <div className="min-w-0 flex-1 pb-0.5">
          <h1 className="truncate font-display text-2xl font-semibold tracking-tight">{name}</h1>
          <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            {profile.displayName && <span>@{profile.username}</span>}
            {profile.nickname && <span>· alias « {profile.nickname} »</span>}
            <CopyId id={profile.userId} />
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 pb-1">
          {profile.isBot && <Badge>Bot</Badge>}
          {profile.banned && <Badge tone="danger">Banni</Badge>}
          {!profile.present && !profile.banned && <Badge tone="warning">A quitté le serveur</Badge>}
          {timedOut && <Badge tone="warning">Exclu jusqu’au {formatDate(profile.timeoutUntil)}</Badge>}
        </div>
      </div>
      <dl className="grid grid-cols-2 border-t border-line-soft sm:grid-cols-4 [&>div]:px-5 [&>div]:py-3.5 [&>div+div]:border-l [&>div+div]:border-line-soft">
        <div><dt className="text-xs text-muted">Arrivée</dt><dd className="mt-0.5 tabular">{formatDate(profile.joinedAt)}</dd></div>
        <div><dt className="text-xs text-muted">Ancienneté</dt><dd className="mt-0.5">{tenure(profile.joinedAt)}</dd></div>
        <div><dt className="text-xs text-muted">Compte créé</dt><dd className="mt-0.5 tabular">{formatDate(profile.accountCreatedAt)}</dd></div>
        <div><dt className="text-xs text-muted">Avertissements actifs</dt><dd className="mt-0.5 tabular">{profile.activeWarns ?? 'Non autorisé'}</dd></div>
      </dl>
      <div className="flex flex-wrap gap-1.5 border-t border-line-soft px-5 py-3.5">
        {profile.roleIds.length === 0 ? <span className="text-[13px] text-muted">Aucun rôle</span> : profile.roleIds.map((id) => <Badge key={id}>{roleNames[id] ?? id}</Badge>)}
      </div>
    </section>
  );
}
