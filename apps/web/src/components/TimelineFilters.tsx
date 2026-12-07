'use client';

import { Bot, Gavel, LifeBuoy, Mic, MessageSquare, StickyNote, Tag, UserCog, UserRound, Wrench, type LucideIcon } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { TimelineCategory } from '@/lib/types';

export const CATEGORY_META: Record<TimelineCategory, { label: string; color: string; icon: LucideIcon }> = {
  member: { label: 'Arrivées et départs', color: '#5aa7e8', icon: UserRound },
  message: { label: 'Messages', color: '#a1a1aa', icon: MessageSquare },
  voice: { label: 'Vocal', color: '#3fb97c', icon: Mic },
  role: { label: 'Rôles', color: '#9b8afb', icon: UserCog },
  nickname: { label: 'Pseudonymes', color: '#e3a72f', icon: Tag },
  sanction: { label: 'Sanctions', color: '#ec5a5f', icon: Gavel },
  note: { label: 'Notes du staff', color: '#f0c05a', icon: StickyNote },
  staff: { label: 'Actions du staff', color: '#e879a6', icon: Wrench },
  ticket: { label: 'Tickets', color: '#2dc4d6', icon: LifeBuoy },
  automation: { label: 'Automatisations', color: '#8e8e98', icon: Bot },
};

export interface TimelineFilterState {
  categories: TimelineCategory[];
  from: string;
  to: string;
  search: string;
  view: 'list' | 'chrono';
}

export const EMPTY_TIMELINE: TimelineFilterState = { categories: [], from: '', to: '', search: '', view: 'list' };

export function TimelineFilters({ value, onChange, allowed }: { value: TimelineFilterState; onChange: (v: TimelineFilterState) => void; allowed: TimelineCategory[] }) {
  const toggle = (c: TimelineCategory) =>
    onChange({ ...value, categories: value.categories.includes(c) ? value.categories.filter((x) => x !== c) : [...value.categories, c] });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Catégories">
        {allowed.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={value.categories.includes(c)}
            onClick={() => toggle(c)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${value.categories.includes(c) ? 'border-accent/60 bg-accent/12 text-fg' : 'border-line text-muted hover:bg-hover hover:text-fg'}`}
          >
            {(() => { const Icon = CATEGORY_META[c].icon; return <Icon className="h-3.5 w-3.5" style={{ color: CATEGORY_META[c].color }} aria-hidden />; })()}
            {CATEGORY_META[c].label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Input className="max-w-56" type="search" aria-label="Rechercher dans la chronologie" placeholder="Rechercher…" value={value.search} onChange={(e) => onChange({ ...value, search: e.target.value })} />
        <label className="flex items-center gap-1 text-xs text-muted">Du <Input className="w-40" type="date" aria-label="Début" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} /></label>
        <label className="flex items-center gap-1 text-xs text-muted">au <Input className="w-40" type="date" aria-label="Fin" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} /></label>
        <div className="ml-auto flex rounded-md border border-line p-0.5 text-xs" role="group" aria-label="Présentation">
          {(['list', 'chrono'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={value.view === v} onClick={() => onChange({ ...value, view: v })} className={`rounded px-3 py-1 transition-colors ${value.view === v ? 'bg-hover text-fg' : 'text-muted hover:text-fg'}`}>
              {v === 'list' ? 'Liste' : 'Chronologique'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
