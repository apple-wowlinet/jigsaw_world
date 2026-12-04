'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface TooltipProps {
  label: string
  shortcut?: string
  side?: 'top' | 'bottom'
  align?: 'center' | 'start' | 'end'
  children: ReactNode
  className?: string
}

/**
 * Lightweight hover/focus tooltip with minimal enter delay (~100ms)
 * so icon-only or compact toolbar controls reveal their function immediately.
 */
export function Tooltip({
  label,
  shortcut,
  side = 'top',
  align = 'center',
  children,
  className,
}: TooltipProps) {
  return (
    <span className={cn('group/tip relative inline-flex', className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none absolute z-[1300] hidden items-center gap-1.5 whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1.5 text-[11px] font-medium text-background opacity-0 shadow-lg ring-1 ring-border/20 transition-all duration-150 delay-0 sm:inline-flex',
          'group-hover/tip:translate-y-0 group-hover/tip:opacity-100 group-hover/tip:delay-100',
          'group-focus-within/tip:translate-y-0 group-focus-within/tip:opacity-100',
          side === 'top' ? 'bottom-full mb-2 translate-y-1' : 'top-full mt-2 -translate-y-1',
          align === 'center' && 'left-1/2 -translate-x-1/2',
          align === 'start' && 'left-0',
          align === 'end' && 'right-0'
        )}
      >
        <span>{label}</span>
        {shortcut ? (
          <kbd className="rounded bg-background/15 px-1 py-0.5 font-mono text-[10px] leading-none text-background/90">
            {shortcut}
          </kbd>
        ) : null}
      </span>
    </span>
  )
}
