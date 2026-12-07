import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Bloc de chargement : balayage lumineux discret (désactivé si l'utilisateur réduit les animations). */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn('animate-shimmer rounded-md bg-[linear-gradient(100deg,var(--color-elevated)_30%,var(--color-hover)_50%,var(--color-elevated)_70%)] bg-[length:200%_100%]', className)}
      {...props}
    />
  );
}
