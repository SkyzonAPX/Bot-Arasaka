'use client';

import { useState, type ReactNode } from 'react';
import { CommandPalette } from '@/components/CommandPalette';
import { Sidebar } from '@/components/Sidebar';
import { Topbar } from '@/components/Topbar';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { AuthProvider } from '@/lib/auth';

function Loading() {
  return (
    <div className="flex min-h-screen">
      <Skeleton className="m-3 hidden w-60 lg:block" />
      <div className="flex-1 space-y-4 p-6">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-40 w-full" />
      </div>
    </div>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  return (
    <AuthProvider fallback={<Loading />}>
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-line bg-surface lg:block">
          <Sidebar />
        </aside>
        <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
          <DialogContent className="left-0 top-0 h-full max-w-64 translate-x-0 translate-y-0 rounded-none p-0">
            <DialogTitle className="sr-only">Menu</DialogTitle>
            <Sidebar onNavigate={() => setMenuOpen(false)} />
          </DialogContent>
        </Dialog>
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onMenu={() => setMenuOpen(true)} onSearch={() => setSearchOpen(true)} />
          <main className="flex-1 p-4 sm:p-6">{children}</main>
        </div>
        <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      </div>
    </AuthProvider>
  );
}
