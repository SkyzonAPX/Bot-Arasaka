'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CATEGORY_META } from '@/components/TimelineFilters';
import { MemberActions } from '@/components/MemberActions';
import { MemberCard } from '@/components/MemberCard';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi, useRoleNames } from '@/lib/hooks';
import { useRealtime } from '@/lib/realtime';
import type { MemberProfile, SanctionRow, TimelineCategory } from '@/lib/types';
import { Activity } from './tabs/Activity';
import { AuditTab } from './tabs/AuditTab';
import { History } from './tabs/History';
import { Info } from './tabs/Info';
import { Messages } from './tabs/Messages';
import { Notes } from './tabs/Notes';
import { Overview } from './tabs/Overview';
import { Roles } from './tabs/Roles';
import { Sanctions } from './tabs/Sanctions';
import { Voice } from './tabs/Voice';

type TabKey = 'overview' | 'info' | 'activity' | 'history' | 'sanctions' | 'roles' | 'notes' | 'messages' | 'voice' | 'audit';

export default function MemberProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const roleNames = useRoleNames();
  const { data: ch } = useApi<{ channels: { id: string; name: string }[] }>('/api/v1/discord/channels', { revalidateOnFocus: false });
  const channelNames = Object.fromEntries((ch?.channels ?? []).map((c) => [c.id, c.name]));
  const { data, error, mutate } = useApi<MemberProfile>(`/api/v1/members/${id}`);
  const [revert, setRevert] = useState<SanctionRow | null>(null);
  const [tab, setTab] = useState<TabKey>('overview');
  useRealtime(['sanction.created', 'sanction.reverted'], () => void mutate());

  if (error) return <p role="alert" className="text-sm text-danger">{error instanceof Error ? error.message : 'Membre introuvable.'}</p>;
  if (!data) return <div className="space-y-4"><Skeleton className="h-72 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-64 w-full" /></div>;
  const timedOut = !!data.timeoutUntil && new Date(data.timeoutUntil) > new Date();
  const refresh = () => void mutate();

  // Les onglets dont l'utilisateur n'a pas la permission ne sont pas affichés.
  const tabs: { key: TabKey; label: string; show: boolean }[] = [
    { key: 'overview', label: 'Vue d’ensemble', show: true },
    { key: 'info', label: 'Informations', show: true },
    { key: 'activity', label: 'Activité', show: can('activity.read') },
    { key: 'history', label: 'Historique', show: can('activity.read') },
    { key: 'sanctions', label: 'Sanctions', show: data.sanctions !== null },
    { key: 'roles', label: 'Rôles', show: true },
    { key: 'notes', label: 'Notes', show: can('member.note') && data.notes !== null },
    { key: 'messages', label: 'Messages', show: can('activity.read') },
    { key: 'voice', label: 'Vocal', show: can('activity.read') },
    { key: 'audit', label: 'Audit', show: can('audit.read') },
  ];
  const visible = tabs.filter((t) => t.show);
  const current = visible.some((t) => t.key === tab) ? tab : 'overview';
  const allowedCategories = (Object.keys(CATEGORY_META) as TimelineCategory[]).filter((c) => (c === 'sanction' ? data.sanctions !== null : c === 'note' ? data.notes !== null : c === 'staff' ? can('audit.read') : true));

  return (
    <div className="space-y-6">
      <MemberCard profile={data} roleNames={roleNames} />
      <div className="flex flex-wrap items-center gap-2">
        {data.category && <Badge>{data.category}</Badge>}
        {data.trustLevel !== null && data.trustLevel > 0 && <Badge tone="success">Confiance {data.trustLevel}/5</Badge>}
        {data.watchStatus && data.watchStatus !== 'none' && <Badge tone="warning">{data.watchStatus === 'watch' ? 'À surveiller' : 'Restreint'}</Badge>}
        {data.tags?.map((t) => <Badge key={t} tone="accent">{t}</Badge>)}
      </div>
      <section aria-label="Actions rapides" className="space-y-2">
        <h2 className="text-[13px] font-medium text-muted">Actions</h2>
        <MemberActions userId={data.userId} present={data.present} banned={data.banned} timedOut={timedOut} can={can} onDone={refresh} />
      </section>
      <div role="tablist" aria-label="Dossier du membre" className="-mx-1 flex gap-1 overflow-x-auto border-b border-line px-1">
        {visible.map((t) => (
          <button key={t.key} role="tab" aria-selected={current === t.key} onClick={() => setTab(t.key)} className={`-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[13px] transition-colors ${current === t.key ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'}`}>{t.label}</button>
        ))}
      </div>
      <div role="tabpanel" key={current} className="animate-fade-in">
        {current === 'overview' && <Overview profile={data} />}
        {current === 'info' && <Info profile={data} can={can} onChange={refresh} />}
        {current === 'activity' && <Activity userId={data.userId} can={can} channelNames={channelNames} />}
        {current === 'history' && <History userId={data.userId} allowed={allowedCategories} />}
        {current === 'sanctions' && data.sanctions && <Sanctions rows={data.sanctions} canRevert={can('sanction.revert')} onRevert={setRevert} />}
        {current === 'roles' && <Roles userId={data.userId} roleIds={data.roleIds} roleNames={roleNames} can={can} onChange={refresh} />}
        {current === 'notes' && data.notes && <Notes userId={data.userId} notes={data.notes} onChange={refresh} />}
        {current === 'messages' && <Messages userId={data.userId} channelNames={channelNames} />}
        {current === 'voice' && <Voice userId={data.userId} channelNames={channelNames} />}
        {current === 'audit' && <AuditTab userId={data.userId} />}
      </div>
      <ConfirmDialog
        open={revert !== null}
        onOpenChange={(o) => !o && setRevert(null)}
        title={`Annuler le cas n°${revert?.caseNumber ?? ''}`}
        description="La sanction sera levée sur Discord lorsque c’est possible et marquée comme annulée."
        confirmLabel="Annuler la sanction"
        onConfirm={async () => {
          if (!revert) return;
          await apiFetch(`/api/v1/sanctions/${revert.id}/revert`, { method: 'POST', body: {} });
          toast.success('Sanction annulée.');
          await mutate();
        }}
      />
    </div>
  );
}
