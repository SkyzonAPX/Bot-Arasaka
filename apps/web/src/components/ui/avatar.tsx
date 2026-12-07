import { cn } from '@/lib/utils';

const SIZES = { xs: 'h-5 w-5 text-[9px]', sm: 'h-7 w-7 text-[11px]', md: 'h-9 w-9 text-xs', lg: 'h-16 w-16 text-xl' } as const;

/** Avatar Discord, avec initiales en repli (jamais d'image cassée). */
export function Avatar({ src, name, size = 'sm', className }: { src?: string | null; name: string; size?: keyof typeof SIZES; className?: string }) {
  if (src) return <img src={src} alt="" className={cn('shrink-0 rounded-full bg-elevated object-cover', SIZES[size], className)} />;
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-hover font-display font-semibold text-muted', SIZES[size], className)}>
      {name.trim().slice(0, 2).toUpperCase() || '?'}
    </span>
  );
}
