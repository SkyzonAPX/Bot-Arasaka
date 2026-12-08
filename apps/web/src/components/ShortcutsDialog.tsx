'use client';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { NAV } from '@/lib/nav';

const GLOBAL: [string, string][] = [
  ['Ctrl K ou /', 'Recherche globale et actions'],
  ['[', 'Réduire ou déployer le menu'],
  ['?', 'Afficher cette aide'],
  ['Échap', 'Fermer un panneau ou une fenêtre'],
];

function Kbd({ children }: { children: string }) {
  return <kbd className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-[11px] text-muted">{children}</kbd>;
}

export function ShortcutsDialog({ open, onOpenChange, can }: { open: boolean; onOpenChange: (o: boolean) => void; can: (p: string) => boolean }) {
  const nav = NAV.filter((n) => n.shortcut && (n.permission === null || can(n.permission)));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogTitle className="font-display text-lg font-semibold">Raccourcis clavier</DialogTitle>
        <DialogDescription className="mt-1 text-[13px] text-muted">Actifs partout, sauf pendant la saisie dans un champ.</DialogDescription>
        <ul className="mt-4 space-y-2 text-[13px]">
          {GLOBAL.map(([k, d]) => (
            <li key={k} className="flex items-center justify-between"><span className="text-muted">{d}</span><Kbd>{k}</Kbd></li>
          ))}
        </ul>
        <p className="mb-2 mt-5 text-xs font-medium text-faint">Aller à… (touche G, puis la lettre)</p>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px]">
          {nav.map((n) => (
            <li key={n.href} className="flex items-center justify-between"><span className="text-muted">{n.label}</span><span className="flex gap-1"><Kbd>g</Kbd><Kbd>{n.shortcut!}</Kbd></span></li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
