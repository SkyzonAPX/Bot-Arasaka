'use client';

import * as Primitive from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

export const DropdownMenu = Primitive.Root;
export const DropdownMenuTrigger = Primitive.Trigger;
export const DropdownMenuSeparator = ({ className, ...p }: ComponentPropsWithoutRef<typeof Primitive.Separator>) => <Primitive.Separator className={cn('-mx-1 my-1 h-px bg-line', className)} {...p} />;
export const DropdownMenuLabel = ({ className, ...p }: ComponentPropsWithoutRef<typeof Primitive.Label>) => <Primitive.Label className={cn('px-2 py-1.5 text-xs text-muted', className)} {...p} />;

export function DropdownMenuContent({ className, sideOffset = 8, ...props }: ComponentPropsWithoutRef<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={sideOffset}
        className={cn('z-50 min-w-52 animate-fade-in rounded-lg border border-line bg-elevated p-1 shadow-pop', className)}
        {...props}
      />
    </Primitive.Portal>
  );
}

export function DropdownMenuItem({ className, danger, ...props }: ComponentPropsWithoutRef<typeof Primitive.Item> & { danger?: boolean }) {
  return (
    <Primitive.Item
      className={cn(
        'flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-hover',
        danger ? 'text-danger' : 'text-fg',
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuCheckboxItem({ className, children, ...props }: ComponentPropsWithoutRef<typeof Primitive.CheckboxItem>) {
  return (
    <Primitive.CheckboxItem
      className={cn('flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-hover', className)}
      onSelect={(e) => e.preventDefault()}
      {...props}
    >
      <span className="flex h-4 w-4 items-center justify-center rounded border border-line bg-surface">
        <Primitive.ItemIndicator>
          <Check className="h-3 w-3 text-accent" aria-hidden />
        </Primitive.ItemIndicator>
      </span>
      {children}
    </Primitive.CheckboxItem>
  );
}
