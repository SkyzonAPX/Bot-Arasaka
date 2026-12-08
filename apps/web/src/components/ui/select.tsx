import { ChevronDown } from 'lucide-react';
import { forwardRef, type SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Liste déroulante native (accessible au clavier et au mobile) avec le style du design system. */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...props }, ref) => (
  <span className={cn('relative inline-block', className)}>
    <select
      ref={ref}
      className="h-9 w-full appearance-none rounded-md border border-line bg-surface pl-3 pr-8 text-[13px] text-fg transition-colors hover:border-faint/60 focus-visible:border-accent/60 disabled:opacity-50"
      {...props}
    >
      {children}
    </select>
    <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-muted" aria-hidden />
  </span>
));
Select.displayName = 'Select';
