'use client';

import * as Primitive from '@radix-ui/react-context-menu';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

export const ContextMenu = Primitive.Root;
export const ContextMenuTrigger = Primitive.Trigger;
export const ContextMenuSeparator = ({ className, ...p }: ComponentPropsWithoutRef<typeof Primitive.Separator>) => <Primitive.Separator className={cn('-mx-1 my-1 h-px bg-line', className)} {...p} />;

export function ContextMenuContent({ className, ...props }: ComponentPropsWithoutRef<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content className={cn('z-50 min-w-48 animate-fade-in rounded-lg border border-line bg-elevated p-1 shadow-pop', className)} {...props} />
    </Primitive.Portal>
  );
}

export function ContextMenuItem({ className, danger, ...props }: ComponentPropsWithoutRef<typeof Primitive.Item> & { danger?: boolean }) {
  return (
    <Primitive.Item
      className={cn('flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none transition-colors data-[disabled]:opacity-40 data-[highlighted]:bg-hover', danger ? 'text-danger' : 'text-fg', className)}
      {...props}
    />
  );
}
