'use client';

import { cn } from '@/lib/utils';

/** Choix exclusif compact (filtre de statut, mode d'affichage…). */
export function Segmented({ label, value, onChange, options, className }: { label: string; value: string; onChange: (v: string) => void; options: readonly (readonly [string, string])[]; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn('flex rounded-md border border-line bg-surface p-0.5', className)}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={cn('rounded px-2.5 py-1 text-xs transition-colors', value === v ? 'bg-hover text-fg' : 'text-muted hover:text-fg')}>
          {text}
        </button>
      ))}
    </div>
  );
}
