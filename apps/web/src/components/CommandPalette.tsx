'use client';

import { Command } from 'cmdk';
import { CornerDownLeft, Gavel, Keyboard, LifeBuoy, LogOut, PanelLeft, UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { visibleNav } from '@/lib/nav';
import type { CursorPage, MemberRow } from '@/lib/types';

interface SearchHit { kind: 'sanction' | 'ticket'; id: string; title: string; subtitle: string; href: string }

export interface PaletteActions { toggleSidebar: () => void; openShortcuts: () => void }

const item = 'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-[13px] text-muted transition-colors data-[selected=true]:bg-hover data-[selected=true]:text-fg';
const heading = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-faint';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <Command.Group heading={title} className={heading}>{children}</Command.Group>;
}

/** Recherche globale (Ctrl/⌘ + K) : pages, actions et membres (recherche serveur, réservée à la permission member.view). */
export function CommandPalette({ open, onOpenChange, actions }: { open: boolean; onOpenChange: (open: boolean) => void; actions: PaletteActions }) {
  const router = useRouter();
  const { can, logout } = useAuth();
  const [value, setValue] = useState('');
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const canMembers = can('member.view');
  const canRecords = can('sanction.view') || can('ticket.read');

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

  useEffect(() => {
    const q = value.trim();
    if (!open || !canMembers || q.length < 2) {
      setMembers([]);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      apiFetch<CursorPage<MemberRow>>(`/api/v1/members?${new URLSearchParams({ query: q, limit: '6' })}`)
        .then((page) => !stale && setMembers(page.items))
        .catch(() => !stale && setMembers([]));
    }, 220);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [value, open, canMembers]);

  useEffect(() => {
    const q = value.trim();
    if (!open || !canRecords || q.length < 1) {
      setHits([]);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      apiFetch<SearchHit[]>(`/api/v1/search?${new URLSearchParams({ q })}`)
        .then((res) => !stale && setHits(res))
        .catch(() => !stale && setHits([]));
    }, 220);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [value, open, canRecords]);

  const run = (fn: () => void) => () => {
    onOpenChange(false);
    setValue('');
    fn();
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Recherche globale"
      shouldFilter
      overlayClassName="fixed inset-0 z-50 animate-fade-in bg-black/65 backdrop-blur-[2px]"
      contentClassName="fixed left-1/2 top-[16%] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 animate-fade-in overflow-hidden rounded-xl border border-line bg-surface shadow-pop"
    >
      <DialogTitle className="sr-only">Recherche globale</DialogTitle>
      <DialogDescription className="sr-only">Rechercher une page, une action ou un membre.</DialogDescription>
      <Command.Input
        value={value}
        onValueChange={setValue}
        placeholder="Membre, cas #, ticket, page, action…"
        className="w-full border-b border-line bg-transparent px-4 py-3.5 text-sm outline-none placeholder:text-faint"
      />
      <Command.List className="max-h-[22rem] overflow-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-[13px] text-muted">Aucun résultat.</Command.Empty>
        {members.length > 0 && (
          <Group title="Membres">
            {members.map((m) => (
              <Command.Item key={m.userId} value={`membre ${m.userId} ${m.displayName ?? ''} ${m.username}`} onSelect={run(() => router.push(`/members/${m.userId}`))} className={item}>
                <Avatar src={m.avatar} name={m.displayName ?? m.username} size="xs" />
                <span className="text-fg">{m.displayName ?? m.username}</span>
                <span className="font-mono text-[11px] text-faint">{m.userId}</span>
              </Command.Item>
            ))}
          </Group>
        )}
        {hits.length > 0 && (
          <Group title="Sanctions et tickets">
            {hits.map((h) => (
              <Command.Item key={`${h.kind}-${h.id}`} value={`${value} ${h.kind} ${h.title} ${h.subtitle}`} onSelect={run(() => router.push(h.href))} className={item}>
                {h.kind === 'sanction' ? <Gavel className="h-4 w-4" aria-hidden /> : <LifeBuoy className="h-4 w-4" aria-hidden />}
                <span className="text-fg">{h.title}</span>
                <span className="truncate text-[11px] text-faint">{h.subtitle}</span>
              </Command.Item>
            ))}
          </Group>
        )}
        <Group title="Pages">
          {visibleNav(can).map((n) => (
            <Command.Item key={n.href} value={`page ${n.label}`} onSelect={run(() => router.push(n.href))} className={item}>
              <n.icon className="h-4 w-4" aria-hidden />
              {n.label}
              {n.shortcut && <span className="ml-auto flex gap-1 font-mono text-[10px] text-faint"><kbd>g</kbd><kbd>{n.shortcut}</kbd></span>}
            </Command.Item>
          ))}
        </Group>
        <Group title="Actions">
          <Command.Item value="action réduire déployer menu" onSelect={run(actions.toggleSidebar)} className={item}><PanelLeft className="h-4 w-4" aria-hidden />Réduire ou déployer le menu<kbd className="ml-auto font-mono text-[10px] text-faint">[</kbd></Command.Item>
          <Command.Item value="action raccourcis clavier aide" onSelect={run(actions.openShortcuts)} className={item}><Keyboard className="h-4 w-4" aria-hidden />Raccourcis clavier<kbd className="ml-auto font-mono text-[10px] text-faint">?</kbd></Command.Item>
          <Command.Item value="action mon compte sessions" onSelect={run(() => router.push('/account'))} className={item}><UserRound className="h-4 w-4" aria-hidden />Mon compte et sessions</Command.Item>
          <Command.Item value="action se déconnecter" onSelect={run(() => void logout())} className={item}><LogOut className="h-4 w-4" aria-hidden />Se déconnecter</Command.Item>
        </Group>
      </Command.List>
      <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-[11px] text-faint">
        <span className="flex items-center gap-1"><CornerDownLeft className="h-3 w-3" aria-hidden />Ouvrir</span>
        <span>↑↓ Naviguer</span>
        <span className="ml-auto">Échap Fermer</span>
      </div>
    </Command.Dialog>
  );
}
