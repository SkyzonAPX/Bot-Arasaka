'use client';

import { BarChart3, DoorOpen, Megaphone, Plus, Tags } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { PollsTab } from '@/components/messages/PollsTab';
import { RolePanelsTab } from '@/components/messages/RolePanelsTab';
import { ScheduledTab } from '@/components/messages/ScheduledTab';
import { WelcomeTab } from '@/components/messages/WelcomeTab';
import { Tabs, type TabItem } from '@/components/ui/tabs';
import { useApi } from '@/lib/hooks';

type TabId = 'annonces' | 'panneaux' | 'sondages' | 'accueil';
const TAB_IDS: TabId[] = ['annonces', 'panneaux', 'sondages', 'accueil'];

export default function MessagesPage() {
  const [tab, setTab] = useState<TabId>('annonces');
  // Compteurs d'onglets : mêmes clés SWR que les onglets, donc une seule requête par liste.
  const { data: sched } = useApi<{ items: { sentAt: string | null }[] }>('/api/v1/messages/scheduled');
  const { data: panels } = useApi<{ items: unknown[] }>('/api/v1/role-panels');
  const { data: polls } = useApi<{ items: { status: string }[] }>('/api/v1/polls');
  const counts = { annonces: sched?.items.filter((m) => !m.sentAt).length, panneaux: panels?.items.length, sondages: polls?.items.filter((p) => p.status === 'open').length };

  // L'onglet actif vit dans l'adresse (#sondages) : lien partageable, retour arrière cohérent.
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1) as TabId;
      if (TAB_IDS.includes(h)) setTab(h);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);
  const select = (id: string) => {
    setTab(id as TabId);
    history.replaceState(null, '', `#${id}`);
  };

  const tabs: TabItem[] = [
    { id: 'annonces', label: 'Annonces', icon: Megaphone, count: counts.annonces },
    { id: 'panneaux', label: 'Panneaux de rôles', icon: Tags, count: counts.panneaux },
    { id: 'sondages', label: 'Sondages', icon: BarChart3, count: counts.sondages },
    { id: 'accueil', label: 'Bienvenue et départ', icon: DoorOpen },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Messages"
        description="Tout ce que le bot publie sur le serveur : annonces, panneaux de rôles, sondages, accueil des membres."
        actions={<Link href="/messages/new" className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-elevated px-3.5 text-[13px] font-medium transition-colors hover:border-faint/60 hover:bg-hover"><Plus className="h-4 w-4" aria-hidden />Nouveau message</Link>}
      />
      <Tabs label="Sections des messages" value={tab} onChange={select} tabs={tabs} />
      <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="animate-fade-in" key={tab}>
        {tab === 'annonces' && <ScheduledTab />}
        {tab === 'panneaux' && <RolePanelsTab />}
        {tab === 'sondages' && <PollsTab />}
        {tab === 'accueil' && <WelcomeTab />}
      </div>
    </div>
  );
}
