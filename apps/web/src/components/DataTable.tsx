'use client';

import { Columns3, MoreHorizontal, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/ui/button';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export interface Column<T> {
  key: string;
  header: string;
  className?: string;
  /** Colonne masquée par défaut (réaffichable via le menu « Colonnes »). */
  defaultHidden?: boolean;
  cell: (row: T) => ReactNode;
}

export interface RowAction {
  label: string;
  icon?: LucideIcon;
  danger?: boolean;
  onSelect: () => void;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  empty: { icon: LucideIcon; title: string; description?: string; action?: ReactNode };
  onRowClick?: (row: T) => void;
  page?: { index: number; pageCount: number; onChange: (index: number) => void };
  /** Si défini, l'utilisateur peut masquer des colonnes ; le choix est mémorisé sous cette clé. */
  storageKey?: string;
  /** Actions par ligne : bouton « ⋯ » et clic droit. Renvoyer un tableau vide masque le menu de la ligne. */
  rowActions?: (row: T) => RowAction[];
  /** Texte de résumé (ex. « 128 sanctions ») affiché dans la barre d'outils du tableau. */
  summary?: ReactNode;
}

const PREFIX = 'arasaka.columns.';
const DENSITY_KEY = 'arasaka.table-compact';

/** Densité des tableaux (compacte ou confortable), commune à toutes les pages et mémorisée. */
function useCompact() {
  const [compact, setCompact] = useState(false);
  useEffect(() => setCompact(localStorage.getItem(DENSITY_KEY) === '1'), []);
  function toggle() {
    setCompact((c) => {
      localStorage.setItem(DENSITY_KEY, c ? '0' : '1');
      return !c;
    });
  }
  return { compact, toggle };
}

function useHiddenColumns(storageKey: string | undefined, defaults: string[]) {
  const [hidden, setHidden] = useState<string[]>(defaults);
  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = localStorage.getItem(PREFIX + storageKey);
      if (raw) setHidden(JSON.parse(raw) as string[]);
    } catch { /* préférence illisible : valeurs par défaut */ }
  }, [storageKey]);
  function toggle(key: string) {
    setHidden((cur) => {
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      if (storageKey) localStorage.setItem(PREFIX + storageKey, JSON.stringify(next));
      return next;
    });
  }
  function reset() {
    setHidden(defaults);
    if (storageKey) localStorage.removeItem(PREFIX + storageKey);
  }
  return { hidden, toggle, reset };
}

export function DataTable<T>({ columns, rows, rowKey, loading, empty, onRowClick, page, storageKey, rowActions, summary }: DataTableProps<T>) {
  const defaults = useMemo(() => columns.filter((c) => c.defaultHidden).map((c) => c.key), [columns]);
  const { hidden, toggle, reset } = useHiddenColumns(storageKey, defaults);
  const density = useCompact();
  if (!loading && rows && rows.length === 0) return <EmptyState {...empty} />;

  const shown = columns.filter((c) => !hidden.includes(c.key) || !c.header);
  const toggleable = columns.filter((c) => c.header);
  const hasToolbar = Boolean(storageKey) || summary !== undefined;
  const colSpan = shown.length + (rowActions ? 1 : 0);

  return (
    <div className="overflow-hidden rounded-xl border border-line animate-fade-in">
      {hasToolbar && (
        <div className="flex items-center justify-between gap-2 border-b border-line-soft bg-surface px-4 py-1.5 text-xs text-muted">
          <span aria-live="polite">{summary}</span>
          {storageKey && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" aria-label="Choisir les colonnes affichées"><Columns3 className="h-3.5 w-3.5" aria-hidden />Colonnes</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-44">
                <DropdownMenuLabel>Colonnes affichées</DropdownMenuLabel>
                {toggleable.map((c) => (
                  <DropdownMenuCheckboxItem key={c.key} checked={!hidden.includes(c.key)} onCheckedChange={() => toggle(c.key)}>{c.header}</DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Affichage</DropdownMenuLabel>
                <DropdownMenuCheckboxItem checked={density.compact} onCheckedChange={density.toggle}>Lignes compactes</DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={reset}>Rétablir par défaut</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="bg-surface text-left text-xs text-muted">
            <tr>
              {shown.map((c) => (
                <th key={c.key} scope="col" className={cn('whitespace-nowrap px-4 py-2.5 font-medium', c.className)}>
                  {c.header}
                </th>
              ))}
              {rowActions && <th scope="col" className="w-10 px-2"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {loading || !rows
              ? Array.from({ length: 6 }, (_, i) => (
                  <tr key={i}>
                    {Array.from({ length: colSpan }, (_, j) => (
                      <td key={j} className="px-4 py-3.5">
                        <Skeleton className="h-4 w-full max-w-40" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => {
                  const actions = rowActions?.(row) ?? [];
                  const tr = (
                    <tr
                      key={rowKey(row)}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(row); } : undefined}
                      tabIndex={onRowClick ? 0 : undefined}
                      className={cn('bg-bg transition-colors', onRowClick && 'cursor-pointer hover:bg-surface focus-visible:bg-surface')}
                    >
                      {shown.map((c) => (
                        <td key={c.key} className={cn('px-4 align-middle', density.compact ? 'py-1' : 'py-2.5', c.className)}>
                          {c.cell(row)}
                        </td>
                      ))}
                      {rowActions && (
                        <td className="px-2 py-1 text-right" onClick={(e) => e.stopPropagation()}>
                          {actions.length > 0 && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button size="sm" variant="ghost" aria-label="Actions de la ligne" className="px-1.5"><MoreHorizontal className="h-4 w-4" aria-hidden /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {actions.map((a) => (
                                  <DropdownMenuItem key={a.label} danger={a.danger ?? false} onSelect={a.onSelect}>{a.icon && <a.icon className="h-4 w-4" aria-hidden />}{a.label}</DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                  if (actions.length === 0) return tr;
                  return (
                    <ContextMenu key={rowKey(row)}>
                      <ContextMenuTrigger asChild>{tr}</ContextMenuTrigger>
                      <ContextMenuContent>
                        {actions.map((a, i) => (
                          <span key={a.label}>
                            {a.danger && i > 0 && <ContextMenuSeparator />}
                            <ContextMenuItem danger={a.danger ?? false} onSelect={a.onSelect}>{a.icon && <a.icon className="h-4 w-4" aria-hidden />}{a.label}</ContextMenuItem>
                          </span>
                        ))}
                      </ContextMenuContent>
                    </ContextMenu>
                  );
                })}
          </tbody>
        </table>
      </div>
      {page && page.pageCount > 1 && (
        <div className="flex items-center justify-between border-t border-line bg-surface px-4 py-2 text-xs text-muted">
          <span>
            Page {page.index + 1} sur {page.pageCount}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" disabled={page.index === 0} onClick={() => page.onChange(page.index - 1)}>
              Précédent
            </Button>
            <Button size="sm" variant="ghost" disabled={page.index + 1 >= page.pageCount} onClick={() => page.onChange(page.index + 1)}>
              Suivant
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
