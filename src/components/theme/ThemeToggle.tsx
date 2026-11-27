'use client'

import { Sun, Moon, Monitor } from 'lucide-react'
import { useTheme } from './ThemeProvider'
import { cn } from '@/lib/utils'

interface ThemeToggleProps {
  className?: string
  variant?: 'icon' | 'dropdown'
}

export function ThemeToggle({ className, variant = 'icon' }: ThemeToggleProps) {
  const { theme, resolvedTheme, mounted, setTheme, toggleTheme } = useTheme()

  const activeIcon = !mounted ? (
    <Sun className="h-4 w-4 text-muted-foreground opacity-60" />
  ) : theme === 'system' ? (
    <Monitor className="h-4 w-4 text-foreground" />
  ) : resolvedTheme === 'dark' ? (
    <Moon className="h-4 w-4 text-primary" />
  ) : (
    <Sun className="h-4 w-4 text-foreground" />
  )

  if (variant === 'dropdown') {
    return (
      <div className={cn('relative group', className)}>
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-secondary/70 transition-colors hover:bg-secondary"
          aria-label="Toggle theme"
        >
          {activeIcon}
        </button>

        <div className="invisible absolute right-0 top-full z-50 mt-2 w-40 rounded-lg border border-border bg-popover opacity-0 shadow-lg transition-all duration-200 group-hover:visible group-hover:opacity-100">
          <div className="p-1">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={cn(
                'flex w-full items-center space-x-2 rounded-md px-3 py-2 text-sm transition-colors',
                theme === 'light' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-secondary'
              )}
            >
              <Sun className="h-4 w-4" />
              <span>Light</span>
              {theme === 'light' && <span className="ml-auto">✓</span>}
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={cn(
                'flex w-full items-center space-x-2 rounded-md px-3 py-2 text-sm transition-colors',
                theme === 'dark' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-secondary'
              )}
            >
              <Moon className="h-4 w-4" />
              <span>Dark</span>
              {theme === 'dark' && <span className="ml-auto">✓</span>}
            </button>
            <button
              type="button"
              onClick={() => setTheme('system')}
              className={cn(
                'flex w-full items-center space-x-2 rounded-md px-3 py-2 text-sm transition-colors',
                theme === 'system' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-secondary'
              )}
            >
              <Monitor className="h-4 w-4" />
              <span>System</span>
              {theme === 'system' && <span className="ml-auto">✓</span>}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={cn(
        'flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-secondary/70 transition-colors hover:bg-secondary',
        className
      )}
      aria-label="Toggle theme"
      title={mounted ? `Theme: ${theme} (click to cycle)` : 'Toggle theme'}
    >
      {activeIcon}
    </button>
  )
}
