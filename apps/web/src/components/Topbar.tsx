'use client';

import { ChevronDown, Keyboard, LogOut, Menu, Search, UserRound } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NotificationBell } from '@/components/NotificationBell';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown';
import { Tooltip } from '@/components/ui/tooltip';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { NAV, isActive } from '@/lib/nav';
import { ROLE_LABELS } from '@/lib/roles';
import { cn } from '@/lib/utils';


/** État réel de la plateforme : l'endpoint de santé vérifie l'API et la base de données. */
function PlatformStatus() {
  const { data, error } = useApi<{ status: string }>('/api/v1/health', { refreshInterval: 30_000, shouldRetryOnError: false });
  const state = error ? 'down' : data ? 'ok' : 'loading';
  const label = { ok: 'Plateforme opérationnelle (API et base de données)', down: 'Plateforme dégradée : la base de données ou l’API ne répond pas', loading: 'Vérification de l’état…' }[state];
  return (
    <Tooltip label={label} side="bottom">
      <span role="status" aria-label={label} className="hidden items-center gap-2 rounded-md px-2 py-1 text-xs text-muted sm:flex">
        <span className={cn('h-1.5 w-1.5 rounded-full', state === 'ok' && 'bg-success shadow-[0_0_0_3px_rgb(63_185_124/0.16)]', state === 'down' && 'bg-danger shadow-[0_0_0_3px_rgb(236_90_95/0.2)]', state === 'loading' && 'bg-faint')} />
        {state === 'ok' ? 'En ligne' : state === 'down' ? 'Dégradé' : '…'}
      </span>
    </Tooltip>
  );
}

export function Topbar({ onMenu, onSearch, onShortcuts }: { onMenu: () => void; onSearch: () => void; onShortcuts: () => void }) {
  const { me, logout } = useAuth();
  const pathname = usePathname();
  const current = NAV.find((n) => isActive(n.href, pathname));
  const name = me.user.globalName ?? me.user.username;
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line-soft bg-bg/80 px-4 backdrop-blur-md">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onMenu} aria-label="Ouvrir le menu">
        <Menu className="h-4 w-4" />
      </Button>
      {current && <p className="hidden shrink-0 font-display text-[15px] font-medium md:block">{current.label}</p>}
      <button
        type="button"
        onClick={onSearch}
        className="group mx-auto flex h-9 w-full max-w-md items-center gap-2 rounded-xl border border-line bg-surface px-3 text-[13px] text-faint transition-colors hover:border-faint/60 hover:text-muted"
      >
        <Search className="h-3.5 w-3.5" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-left">Rechercher un membre, une page, une action…</span>
        <kbd className="hidden rounded border border-line bg-bg px-1.5 font-mono text-[10px] sm:block">Ctrl K</kbd>
      </button>
      <div className="flex items-center gap-1">
        <PlatformStatus />
        <NotificationBell />
        <Tooltip label="Raccourcis clavier ( ? )" side="bottom">
          <Button variant="ghost" size="icon" onClick={onShortcuts} aria-label="Raccourcis clavier" className="hidden sm:inline-flex">
            <Keyboard className="h-4 w-4" />
          </Button>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 transition-colors hover:bg-hover" aria-label="Menu du compte">
              <Avatar src={me.user.avatar ? `https://cdn.discordapp.com/avatars/${me.user.id}/${me.user.avatar}.png?size=64` : null} name={name} size="sm" />
              <span className="hidden max-w-32 truncate text-[13px] sm:block">{name}</span>
              <ChevronDown className="hidden h-3.5 w-3.5 text-faint sm:block" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>
              <span className="block text-[13px] text-fg">{name}</span>
              {me.role && <span className="text-xs">{ROLE_LABELS[me.role] ?? me.role}</span>}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/account"><UserRound className="h-4 w-4 text-muted" aria-hidden />Mon compte</Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onShortcuts}><Keyboard className="h-4 w-4 text-muted" aria-hidden />Raccourcis clavier</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem danger onSelect={() => void logout()}><LogOut className="h-4 w-4" aria-hidden />Se déconnecter</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
