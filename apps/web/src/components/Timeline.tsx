'use client';

import { History } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { CATEGORY_META } from '@/components/TimelineFilters';
import { Badge } from '@/components/ui/badge';
import { formatDate, formatDay } from '@/lib/format';
import type { TimelineItem } from '@/lib/types';

const ORIGIN_LABEL: Record<TimelineItem['origin'], string> = { discord: 'Événement Discord', inferred: 'Déduit', staff: 'Action du staff', system: 'Automatique' };

function Row({ item, chrono }: { item: TimelineItem; chrono: boolean }) {
  const [open, setOpen] = useState(false);
  const meta = CATEGORY_META[item.category];
  return (
    <li className={chrono ? 'relative border-l-2 pb-4 pl-5' : 'rounded-xl border border-line bg-surface p-3 transition-colors hover:border-faint/50'} style={chrono ? { borderColor: meta.color } : undefined}>
      {chrono && <span className="absolute -left-[7px] top-1 h-3 w-3 rounded-full" style={{ background: meta.color }} aria-hidden />}
      <button type="button" className="flex w-full items-start gap-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span aria-hidden className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md" style={{ background: `${meta.color}1f`, color: meta.color }}><meta.icon className="h-3.5 w-3.5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{item.title}</span>
          <span className="block text-xs text-muted">{formatDate(item.at)} — {meta.label}</span>
        </span>
        {item.origin === 'inferred' && <Badge tone="warning">Déduit</Badge>}
      </button>
      {item.caseNumber !== undefined && (
        <Link href={`/moderation?case=${item.caseNumber}`} className="ml-8 mt-1 inline-block text-xs text-[#f0707f] hover:underline">Voir le dossier n°{item.caseNumber}</Link>
      )}
      {open && (
        <dl className="ml-8 mt-2 space-y-1 text-xs">
          <div><dt className="inline text-muted">Origine : </dt><dd className="inline">{ORIGIN_LABEL[item.origin]}</dd></div>
          {item.actorId && <div><dt className="inline text-muted">Auteur : </dt><dd className="inline font-mono">{item.actorId}</dd></div>}
          {Object.entries(item.data).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => (
            <div key={k}><dt className="inline text-muted">{k} : </dt><dd className="inline break-all">{typeof v === 'string' ? v : JSON.stringify(v)}</dd></div>
          ))}
        </dl>
      )}
    </li>
  );
}

/** Fil d'événements : « liste » (cartes) ou « chronologique » (ligne verticale), groupé par jour. */
export function Timeline({ items, view, observedSince }: { items: TimelineItem[]; view: 'list' | 'chrono'; observedSince?: string | null }) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="Aucune donnée enregistrée"
        description={observedSince ? `Le bot n'observe ce membre que depuis le ${new Date(observedSince).toLocaleDateString('fr-FR')}.` : 'Aucun événement ne correspond à ces filtres. Le bot n’enregistre que ce qu’il observe : rien n’est reconstitué avant son installation.'}
      />
    );
  }
  const groups = new Map<string, TimelineItem[]>();
  for (const i of items) {
    const key = new Date(i.at).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' });
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  return (
    <div className="space-y-5">
      {[...groups].map(([day, list]) => (
        <section key={day} aria-label={formatDay(list[0]!.at)}>
          <h3 className="mb-2 text-xs font-medium text-faint first-letter:uppercase">{formatDay(list[0]!.at)}</h3>
          <ul className={view === 'chrono' ? 'ml-1' : 'space-y-2'}>{list.map((i) => <Row key={i.id} item={i} chrono={view === 'chrono'} />)}</ul>
        </section>
      ))}
    </div>
  );
}
