'use client';

import { SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface MemberFilterState {
  query: string;
  status: string;
  sort: string;
  roleId: string;
  tag: string;
  category: string;
  joinedWithinDays: string;
  minSanctions: string;
  minWarns: string;
  inactiveForDays: string;
  minMessages: string;
  hasNote: boolean;
  hasActiveTimeout: boolean;
  hasVoice: boolean;
}

export const EMPTY_FILTER: MemberFilterState = {
  query: '', status: '', sort: 'joined_desc', roleId: '', tag: '', category: '', joinedWithinDays: '', minSanctions: '', minWarns: '',
  inactiveForDays: '', minMessages: '', hasNote: false, hasActiveTimeout: false, hasVoice: false,
};

/** Convertit l'état de la barre en paramètres d'URL de l'API (liste, export et actions groupées partagent les mêmes). */
export function filterToParams(f: MemberFilterState, now: Date = new Date()): URLSearchParams {
  const p = new URLSearchParams();
  const set = (k: string, v: string) => v.trim() && p.set(k, v.trim());
  set('query', f.query); set('status', f.status); set('roleId', f.roleId); set('tag', f.tag); set('category', f.category);
  set('minSanctions', f.minSanctions); set('minWarns', f.minWarns); set('inactiveForDays', f.inactiveForDays); set('minMessages', f.minMessages);
  if (f.sort && f.sort !== 'joined_desc') p.set('sort', f.sort);
  const days = Number(f.joinedWithinDays);
  if (days > 0) p.set('joinedAfter', new Date(now.getTime() - days * 86_400_000).toISOString());
  if (f.hasNote) p.set('hasNote', 'true');
  if (f.hasActiveTimeout) p.set('hasActiveTimeout', 'true');
  if (f.hasVoice) p.set('hasVoice', 'true');
  return p;
}

interface Props {
  value: MemberFilterState;
  onChange: (v: MemberFilterState) => void;
  roles: { id: string; name: string }[];
  can: (permission: string) => boolean;
}

export function MemberSearchBar({ value, onChange, roles, can }: Props) {
  const [open, setOpen] = useState(false);
  const set = <K extends keyof MemberFilterState>(k: K, v: MemberFilterState[K]) => onChange({ ...value, [k]: v });
  const sel = 'h-9 rounded-md border border-line bg-surface px-2.5 text-[13px] transition-colors hover:border-faint/60';
  const num = (k: 'joinedWithinDays' | 'minSanctions' | 'minWarns' | 'inactiveForDays' | 'minMessages', label: string, show = true) =>
    show && (
      <label className="space-y-1 text-xs text-muted">
        {label}
        <Input inputMode="numeric" value={value[k]} onChange={(e) => set(k, e.target.value.replace(/\D/g, ''))} />
      </label>
    );
  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="max-w-sm flex-1" type="search" placeholder="Nom, pseudo ou identifiant" aria-label="Rechercher" value={value.query} onChange={(e) => set('query', e.target.value)} />
        <select aria-label="Statut" className={sel} value={value.status} onChange={(e) => set('status', e.target.value)}>
          <option value="">Tous</option>
          <option value="present">Présents</option>
          <option value="left">Partis</option>
        </select>
        <select aria-label="Tri" className={sel} value={value.sort} onChange={(e) => set('sort', e.target.value)}>
          <option value="joined_desc">Arrivée : récents d’abord</option>
          <option value="joined_asc">Arrivée : anciens d’abord</option>
          <option value="name">Nom</option>
          {can('activity.read') && <option value="activity_desc">Dernière activité</option>}
          {can('activity.read') && <option value="messages_desc">Nombre de messages</option>}
        </select>
        <Button variant={open ? 'secondary' : 'ghost'} aria-expanded={open} onClick={() => setOpen(!open)}><SlidersHorizontal className="h-4 w-4" aria-hidden />Filtres avancés</Button>
        <Button variant="ghost" onClick={() => onChange(EMPTY_FILTER)}>Réinitialiser</Button>
      </div>
      {open && (
        <div className="grid animate-fade-in gap-3 border-t border-line-soft pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-xs text-muted">
            Rôle
            <select aria-label="Rôle" className={`${sel} w-full`} value={value.roleId} onChange={(e) => set('roleId', e.target.value)}>
              <option value="">Tous</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          {num('joinedWithinDays', 'Arrivé depuis moins de (jours)')}
          {num('minSanctions', 'Sanctions (minimum)', can('sanction.view'))}
          {num('minWarns', 'Avertissements actifs (minimum)', can('sanction.view'))}
          {num('inactiveForDays', 'Sans activité depuis (jours)', can('activity.read'))}
          {num('minMessages', 'Messages observés (minimum)', can('activity.read'))}
          {can('member.tags') && <label className="space-y-1 text-xs text-muted">Étiquette<Input value={value.tag} onChange={(e) => set('tag', e.target.value)} /></label>}
          {can('member.profile') && <label className="space-y-1 text-xs text-muted">Catégorie<Input value={value.category} onChange={(e) => set('category', e.target.value)} /></label>}
          <div className="flex flex-wrap items-end gap-4 text-sm sm:col-span-2 lg:col-span-4">
            {can('member.note') && <label className="flex items-center gap-2"><input type="checkbox" checked={value.hasNote} onChange={(e) => set('hasNote', e.target.checked)} />Avec note interne</label>}
            {can('sanction.view') && <label className="flex items-center gap-2"><input type="checkbox" checked={value.hasActiveTimeout} onChange={(e) => set('hasActiveTimeout', e.target.checked)} />Exclusion en cours</label>}
            {can('activity.read') && <label className="flex items-center gap-2"><input type="checkbox" checked={value.hasVoice} onChange={(e) => set('hasVoice', e.target.checked)} />A déjà été en vocal</label>}
          </div>
        </div>
      )}
    </div>
  );
}
