'use client';

import { LogOut, Menu, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/lib/auth';

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super Administrateur',
  ADMIN: 'Administrateur',
  MOD_LEAD: 'Responsable modération',
  MODERATOR: 'Modérateur',
  SUPPORT: 'Support',
  READER: 'Lecteur',
};

export function Topbar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const { me, logout } = useAuth();
  return (
    <header className="flex h-14 items-center gap-3 border-b border-line bg-bg px-4">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Ouvrir le menu">
        <Menu className="h-4 w-4" />
      </Button>
      <button
        type="button"
        onClick={onSearch}
        className="flex h-9 w-full max-w-sm items-center gap-2 rounded-md border border-line bg-surface px-3 text-sm text-muted hover:text-fg"
      >
        <Search className="h-4 w-4" aria-hidden />
        <span className="flex-1 text-left">Rechercher…</span>
        <kbd className="hidden rounded border border-line px-1.5 font-mono text-[10px] sm:block">Ctrl K</kbd>
      </button>
      <div className="ml-auto flex items-center gap-3">
        {me.role && <Badge tone="accent">{ROLE_LABELS[me.role] ?? me.role}</Badge>}
        <span className="hidden text-sm text-muted sm:block">{me.user.globalName ?? me.user.username}</span>
        <Button variant="ghost" size="icon" onClick={() => void logout()} aria-label="Se déconnecter">
          <LogOut className="h-4 w-4" />
        </Button>
      </div>
    </header>
  );
}
