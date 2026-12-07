'use client';

import { Bookmark, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import { loadViews, saveViews, upsertView, type SavedView } from '@/lib/savedViews';

/** Vues enregistrées (filtres nommés) d'une page. `scope` identifie la page ; stockage local, par utilisateur. */
export function SavedViews<T>({ scope, current, onApply }: { scope: string; current: T; onApply: (value: T) => void }) {
  const { me } = useAuth();
  const [views, setViews] = useState<SavedView<T>[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  useEffect(() => setViews(loadViews<T>(scope, me.user.id)), [scope, me.user.id]);

  const persist = (next: SavedView<T>[]) => {
    try {
      saveViews(scope, me.user.id, next);
      setViews(next);
    } catch {
      toast.error('Enregistrement impossible : le stockage du navigateur est indisponible.');
    }
  };

  return (
    <div className="relative">
      <Button variant={open ? 'secondary' : 'ghost'} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bookmark className="h-4 w-4" aria-hidden />Vues{views.length > 0 && <span className="text-xs text-muted">{views.length}</span>}
      </Button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-72 animate-fade-in space-y-2 rounded-lg border border-line bg-elevated p-3 shadow-pop">
          {views.length === 0 ? (
            <p className="text-xs text-muted">Aucune vue enregistrée. Réglez vos filtres puis donnez-leur un nom.</p>
          ) : (
            <ul className="space-y-1">
              {views.map((v) => (
                <li key={v.id} className="flex items-center gap-1">
                  <button type="button" className="min-w-0 flex-1 truncate rounded px-2 py-1 text-left text-[13px] hover:bg-hover" onClick={() => { onApply(v.value); setOpen(false); }}>{v.name}</button>
                  <button type="button" aria-label={`Supprimer la vue ${v.name}`} className="rounded p-1 text-muted hover:text-danger" onClick={() => persist(views.filter((x) => x.id !== v.id))}><Trash2 className="h-3.5 w-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
          <form className="flex gap-2 border-t border-line-soft pt-2" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; persist(upsertView(views, name, current)); setName(''); toast.success('Vue enregistrée.'); }}>
            <Input aria-label="Nom de la vue" placeholder="Nom de la vue" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" size="sm" disabled={!name.trim()}>Enregistrer</Button>
          </form>
        </div>
      )}
    </div>
  );
}
