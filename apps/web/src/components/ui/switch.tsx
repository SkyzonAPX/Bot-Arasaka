'use client';

import { cn } from '@/lib/utils';

/** Interrupteur (role="switch"), pilotable au clavier. `label` sert de nom accessible. */
export function Switch({ checked, onChange, label, disabled, className }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative h-5 w-9 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50', checked ? 'border-accent bg-accent' : 'border-line bg-elevated', className)}
    >
      <span className={cn('absolute left-0.5 top-0.5 h-3.5 w-3.5 rounded-full bg-fg transition-transform', checked && 'translate-x-4')} />
    </button>
  );
}
