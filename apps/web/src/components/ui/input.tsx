import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'h-9 w-full rounded-md border border-line bg-surface px-3 text-[13px] text-fg transition-colors placeholder:text-faint hover:border-faint/60 focus-visible:border-accent/60 disabled:opacity-50',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';
