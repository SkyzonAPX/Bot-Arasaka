'use client';

import { Command } from 'cmdk';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { visibleNav } from '@/lib/nav';

/** Recherche globale (Ctrl/⌘ + K). Les sources de recherche (membres, sanctions…) s'ajoutent avec leurs modules. */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const { can } = useAuth();
  const [value, setValue] = useState('');

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Recherche globale"
      className="fixed left-1/2 top-[18%] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-surface shadow-2xl"
    >
      <Command.Input
        value={value}
        onValueChange={setValue}
        placeholder="Aller à…"
        className="w-full border-b border-line bg-transparent px-4 py-3 text-sm outline-none placeholder:text-muted"
      />
      <Command.List className="max-h-80 overflow-auto p-2">
        <Command.Empty className="px-3 py-6 text-center text-sm text-muted">Aucun résultat.</Command.Empty>
        {visibleNav(can).map((item) => (
          <Command.Item
            key={item.href}
            value={item.label}
            onSelect={() => {
              onOpenChange(false);
              router.push(item.href);
            }}
            className="flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm text-muted data-[selected=true]:bg-elevated data-[selected=true]:text-fg"
          >
            <item.icon className="h-4 w-4" aria-hidden />
            {item.label}
          </Command.Item>
        ))}
      </Command.List>
    </Command.Dialog>
  );
}
