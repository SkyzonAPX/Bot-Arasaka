'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CommandPalette } from '@/components/CommandPalette';
import { ShortcutsDialog } from '@/components/ShortcutsDialog';
import { Sidebar } from '@/components/Sidebar';
import { Topbar } from '@/components/Topbar';
import { Dialog, DialogDescription, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useGlobalShortcuts } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'arasaka.sidebar-collapsed';

function Loading() {
  return (
    <div className="flex min-h-screen">
      <Skeleton className="hidden w-64 shrink-0 rounded-none lg:block" />
      <div className="flex-1 space-y-4 p-6">
        <Skeleton className="h-9 w-72" />
        <div className="grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { can } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(localStorage.getItem(STORAGE_KEY) === '1');
  }, []);
  const toggleSidebar = useCallback(() => {
    setCollapsed((c) => {
      localStorage.setItem(STORAGE_KEY, c ? '0' : '1');
      return !c;
    });
  }, []);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const handlers = useMemo(() => ({ toggleSidebar, openHelp }), [toggleSidebar, openHelp]);
  useGlobalShortcuts(can, handlers);

  return (
    <div className="flex min-h-screen">
      <aside className={cn('sticky top-0 hidden h-screen shrink-0 border-r border-line-soft bg-surface transition-[width] duration-200 ease-out lg:block', collapsed ? 'w-[4.25rem]' : 'w-64')}>
        <Sidebar collapsed={collapsed} onToggle={toggleSidebar} />
      </aside>
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="p-0">
          <DialogTitle className="sr-only">Menu</DialogTitle>
          <DialogDescription className="sr-only">Navigation principale</DialogDescription>
          <Sidebar onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Dialog>
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenu={() => setMenuOpen(true)} onSearch={() => setSearchOpen(true)} onShortcuts={openHelp} />
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} actions={{ toggleSidebar, openShortcuts: openHelp }} />
      <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} can={can} />
    </div>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider fallback={<Loading />}>
      <TooltipProvider>
        <Shell>{children}</Shell>
      </TooltipProvider>
    </AuthProvider>
  );
}
