import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium leading-4 ring-1 ring-inset', {
  variants: {
    tone: {
      neutral: 'bg-elevated text-muted ring-line',
      accent: 'bg-accent/12 text-[#f0707f] ring-accent/30',
      success: 'bg-success/12 text-success ring-success/25',
      warning: 'bg-warning/12 text-warning ring-warning/25',
      danger: 'bg-danger/12 text-danger ring-danger/25',
      info: 'bg-info/12 text-info ring-info/25',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export function Badge({ className, tone, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
