'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { visibleNav } from '@/lib/nav';

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

/** Raccourcis globaux : « g » puis une lettre pour naviguer, « [ » pour le menu, « ? » pour l'aide, « / » pour la recherche. */
export function useGlobalShortcuts(can: (p: string) => boolean, handlers: { toggleSidebar: () => void; openHelp: () => void; openSearch?: () => void }): void {
  const router = useRouter();
  useEffect(() => {
    let armed = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const k = e.key;
      if (armed && Date.now() - armed < 1200) {
        armed = 0;
        const target = visibleNav(can).find((n) => n.shortcut === k.toLowerCase());
        if (target) {
          e.preventDefault();
          router.push(target.href);
        }
        return;
      }
      armed = 0;
      if (k === 'g') armed = Date.now();
      else if (k === '[') handlers.toggleSidebar();
      else if (k === '?') handlers.openHelp();
      else if (k === '/' && handlers.openSearch) {
        e.preventDefault();
        handlers.openSearch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [can, router, handlers]);
}
