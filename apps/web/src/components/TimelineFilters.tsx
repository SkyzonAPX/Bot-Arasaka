'use client';

import { Input } from '@/components/ui/input';
import type { TimelineCategory } from '@/lib/types';

export const CATEGORY_META: Record<TimelineCategory, { label: string; color: string; icon: string }> = {
  member: { label: 'Arrivées et départs', color: '#38bdf8', icon: '👤' },
  message: { label: 'Messages', color: '#a3a3a3', icon: '💬' },
  voice: { label: 'Vocal', color: '#34d399', icon: '🎙️' },
  role: { label: 'Rôles', color: '#a78bfa', icon: '🛡️' },
  nickname: { label: 'Pseudonymes', color: '#f59e0b', icon: '🏷️' },
  sanction: { label: 'Sanctions', color: '#ef4444', icon: '⚖️' },
  note: { label: 'Notes du staff', color: '#fbbf24', icon: '📝' },
  staff: { label: 'Actions du staff', color: '#f472b6', icon: '🧰' },
  ticket: { label: 'Tickets', color: '#22d3ee', icon: '🎫' },
  automation: { label: 'Automatisations', color: '#94a3b8', icon: '🤖' },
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
            className={`rounded-full border px-3 py-1 text-xs ${value.categories.includes(c) ? 'border-accent bg-accent/15 text-fg' : 'border-line text-muted hover:bg-elevated'}`}
          >
            <span aria-hidden>{CATEGORY_META[c].icon}</span> {CATEGORY_META[c].label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Input className="max-w-56" type="search" aria-label="Rechercher dans la chronologie" placeholder="Rechercher…" value={value.search} onChange={(e) => onChange({ ...value, search: e.target.value })} />
        <label className="flex items-center gap-1 text-xs text-muted">Du <Input className="w-40" type="date" aria-label="Début" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} /></label>
        <label className="flex items-center gap-1 text-xs text-muted">au <Input className="w-40" type="date" aria-label="Fin" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} /></label>
        <div className="ml-auto flex overflow-hidden rounded-md border border-line text-xs" role="group" aria-label="Présentation">
          {(['list', 'chrono'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={value.view === v} onClick={() => onChange({ ...value, view: v })} className={`px-3 py-1.5 ${value.view === v ? 'bg-elevated text-fg' : 'text-muted'}`}>
              {v === 'list' ? 'Liste' : 'Chronologique'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
