import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
  {
    variants: {
      variant: {
        default: 'border-slate-700 bg-slate-800/80 text-slate-200',
        emerald:
          'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
        crimson: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
        amber: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
        cyan: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
