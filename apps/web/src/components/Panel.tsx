import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Surface de contenu : un titre, une action facultative, un corps. Une seule bordure, pas de carte dans la carte. */
export function Panel({ title, action, children, className, bodyClassName }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn('rounded-xl border border-line bg-surface', className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-3.5">
          {title && <h2 className="font-display text-[15px] font-medium">{title}</h2>}
          {action}
        </div>
      )}
      <div className={cn('p-4', title && 'pt-2', bodyClassName)}>{children}</div>
    </section>
  );
}
