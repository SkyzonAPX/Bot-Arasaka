import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export interface Column<T> {
  key: string;
  header: string;
  className?: string;
  cell: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  empty: { icon: LucideIcon; title: string; description?: string };
  onRowClick?: (row: T) => void;
  page?: { index: number; pageCount: number; onChange: (index: number) => void };
}

export function DataTable<T>({ columns, rows, rowKey, loading, empty, onRowClick, page }: DataTableProps<T>) {
  if (!loading && rows && rows.length === 0) return <EmptyState {...empty} />;
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead className="bg-surface text-left text-xs text-muted">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={cn('whitespace-nowrap px-4 py-2.5 font-medium', c.className)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {loading || !rows
            ? Array.from({ length: 6 }, (_, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.key} className="px-4 py-3.5">
                      <Skeleton className="h-4 w-full max-w-40" />
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn('bg-bg transition-colors', onRowClick && 'cursor-pointer hover:bg-surface')}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={cn('px-4 py-2.5', c.className)}>
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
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
