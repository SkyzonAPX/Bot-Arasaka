'use client';

import { Bell, LifeBuoy, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDate } from '@/lib/format';
import { useRealtime } from '@/lib/realtime';
import { cn } from '@/lib/utils';

interface Notification {
  id: string; kind: 'security' | 'ticket' | 'audit' | 'system' | 'report'; level: 'info' | 'warning' | 'critical';
  title: string; detail: string; href: string; at: string; unread: boolean;
}

/** Centre de notifications : alertes de sécurité récentes et tickets sans responsable, selon les permissions. */
export function NotificationBell() {
  const { data, mutate } = useApi<{ items: Notification[]; unread: number }>('/api/v1/notifications', { refreshInterval: 60_000, shouldRetryOnError: false });
  useRealtime(['security.alert', 'ticket.updated'], () => void mutate());
  const unread = data?.unread ?? 0;
  const markSeen = () => void apiFetch('/api/v1/notifications/seen', { method: 'POST', body: {} }).then(() => mutate()).catch(() => undefined);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={unread > 0 ? `Notifications (${unread} non lues)` : 'Notifications'} className="relative">
          <Bell className="h-4 w-4" />
          {unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-medium text-white">{unread > 9 ? '9+' : unread}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between">
          <span>Notifications</span>
          {unread > 0 && <button type="button" className="text-xs text-accent hover:underline" onClick={markSeen}>Tout marquer comme lu</button>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {!data || data.items.length === 0 ? (
          <p className="px-3 py-6 text-center text-[13px] text-muted">{data ? 'Rien à signaler.' : 'Chargement…'}</p>
        ) : (
          data.items.map((n) => (
            <DropdownMenuItem key={n.id} asChild>
              <Link href={n.href} className="items-start gap-2">
                {n.kind !== 'ticket' ? <ShieldAlert className={cn('mt-0.5 h-4 w-4 shrink-0', n.level === 'critical' ? 'text-danger' : 'text-warning')} aria-hidden /> : <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />}
                <span className="min-w-0">
                  <span className={cn('block truncate text-[13px]', n.unread ? 'font-medium text-fg' : 'text-muted')}>{n.title}</span>
                  <span className="block truncate text-xs text-muted">{n.detail}</span>
                  <span className="block text-[11px] text-faint">{formatDate(n.at)}</span>
                </span>
              </Link>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
