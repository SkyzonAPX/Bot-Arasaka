'use client';

import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Avatar } from '@/components/ui/avatar';
import { Tooltip } from '@/components/ui/tooltip';
import { useAppearance } from '@/components/ThemeProvider';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { groupedNav, isActive } from '@/lib/nav';
import type { Overview } from '@/lib/types';
import { cn } from '@/lib/utils';

export function BrandMark({ className }: { className?: string }) {
  const { logoUrl, brandName } = useAppearance();
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" aria-hidden referrerPolicy="no-referrer" className={cn('h-8 w-8 shrink-0 rounded-lg object-contain', className)} />;
  }
  return (
    <span aria-hidden className={cn('relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent font-display text-[15px] font-bold text-accent-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.2)]', className)}>
      {brandName.charAt(0).toUpperCase()}
      <span className="absolute -bottom-px -right-px h-2 w-2 rounded-sm bg-bg" />
    </span>
  );
}

/** Nom et sous-titre de la marque (page de connexion). */
export function BrandTitle() {
  const { brandName, tagline } = useAppearance();
  return (
    <div className="leading-tight">
      <p className="font-display text-lg font-semibold tracking-tight">{brandName}</p>
      <p className="text-xs text-muted">{tagline}</p>
    </div>
  );
}

/** Barre latérale : marque, identité du serveur (mono-serveur), navigation groupée, réductible en rail d'icônes. */
export function Sidebar({ collapsed = false, onToggle, onNavigate }: { collapsed?: boolean; onToggle?: () => void; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { can } = useAuth();
  const groups = groupedNav(can);
  const { data } = useApi<Overview>('/api/v1/overview', { refreshInterval: 60_000 });
  const guild = data?.guild;
  const { brandName, tagline } = useAppearance();

  return (
    <nav aria-label="Navigation principale" className="flex h-full flex-col">
      <div className={cn('flex h-14 shrink-0 items-center gap-2.5 border-b border-line-soft px-4', collapsed && 'justify-center px-0')}>
        <BrandMark />
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <p className="font-display text-[15px] font-semibold tracking-tight">{brandName}</p>
            <p className="text-[11px] text-faint">{tagline}</p>
          </div>
        )}
      </div>

      <div className={cn('px-3 pt-3', collapsed && 'px-2')}>
        <Tooltip label={guild ? `${guild.name} · ${guild.memberCount} membres` : 'Serveur'} side="right">
          <div className={cn('flex items-center gap-2.5 rounded-lg border border-line bg-elevated/60 p-2', collapsed && 'justify-center border-transparent bg-transparent p-1')} data-testid="guild-identity">
            {guild ? <Avatar src={guild.iconUrl} name={guild.name} size="md" className="rounded-lg" /> : <span className="h-9 w-9 animate-pulse rounded-lg bg-hover" />}
            {!collapsed && (
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[13px] font-medium">{guild?.name ?? 'Serveur Discord'}</p>
                <p className="text-[11px] text-muted tabular">{guild ? `${guild.memberCount.toLocaleString('fr-FR')} membres` : 'Chargement…'}</p>
              </div>
            )}
          </div>
        </Tooltip>
      </div>

      <div className="mt-2 flex-1 space-y-4 overflow-y-auto px-3 py-2">
        {groups.map(({ group, items }) => (
          <div key={group || 'main'} className="space-y-0.5">
            {group && !collapsed && <p className="px-2.5 pb-1 pt-1 text-[11px] font-medium text-faint">{group}</p>}
            {group && collapsed && <div className="mx-2 mb-1 h-px bg-line-soft" aria-hidden />}
            {items.map((item) => {
              const active = isActive(item.href, pathname);
              const link = (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  className={cn(
                    'group relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg',
                    collapsed && 'justify-center px-0',
                    active && 'bg-hover text-fg',
                  )}
                >
                  {active && <span aria-hidden className="absolute -left-3 top-2 h-5 w-[3px] rounded-r-full bg-accent" />}
                  <item.icon className={cn('h-4 w-4 shrink-0 transition-colors', active && 'text-accent')} aria-hidden />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                  {!collapsed && item.shortcut && (
                    <kbd className="ml-auto hidden font-mono text-[10px] text-faint opacity-0 transition-opacity group-hover:opacity-100 lg:block">g {item.shortcut}</kbd>
                  )}
                </Link>
              );
              return collapsed ? (
                <Tooltip key={item.href} label={item.label} side="right">
                  {link}
                </Tooltip>
              ) : (
                link
              );
            })}
          </div>
        ))}
      </div>

      {onToggle && (
        <div className="shrink-0 border-t border-line-soft p-3">
          <Tooltip label={collapsed ? 'Déployer le menu ( [ )' : 'Réduire le menu ( [ )'} side="right">
            <button
              type="button"
              onClick={onToggle}
              aria-label={collapsed ? 'Déployer le menu' : 'Réduire le menu'}
              className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-xs text-faint transition-colors hover:bg-hover hover:text-fg', collapsed && 'justify-center px-0')}
            >
              {collapsed ? <ChevronsRight className="h-4 w-4" aria-hidden /> : <><ChevronsLeft className="h-4 w-4" aria-hidden />Réduire</>}
            </button>
          </Tooltip>
        </div>
      )}
    </nav>
  );
}
