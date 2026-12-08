'use client';

import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface TabItem { id: string; label: string; icon?: LucideIcon; count?: number | undefined }

/** Onglets de section (souligné d'accent) ; chaque panneau associé doit porter role="tabpanel" et aria-labelledby={`tab-${id}`}. */
export function Tabs({ value, onChange, tabs, label }: { value: string; onChange: (id: string) => void; tabs: TabItem[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line-soft">
      {tabs.map(({ id, label: text, icon: Icon, count }) => {
        const active = value === id;
        return (
          <button
            key={id}
            id={`tab-${id}`}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(id)}
            className={cn(
              '-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-[13px] font-medium transition-colors',
              active ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg',
            )}
          >
            {Icon && <Icon className="h-4 w-4" aria-hidden />}
            {text}
            {count !== undefined && <span className={cn('rounded-full px-1.5 text-[11px] tabular', active ? 'bg-accent/15 text-fg' : 'bg-elevated text-muted')}>{count}</span>}
          </button>
        );
      })}
    </div>
  );
}
