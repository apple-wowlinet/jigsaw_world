'use client'

import { Check } from 'lucide-react'
import { usePuzzleStatus } from '@/components/puzzle/puzzle-status-context'

export function PuzzleStatusBadge({
  puzzleUuid,
  slug,
}: {
  puzzleUuid?: string
  slug?: string
}) {
  const status = usePuzzleStatus(puzzleUuid, slug)

  if (status.completed) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-primary/95 px-2.5 py-0.5 text-[11px] font-bold text-primary-foreground shadow-sm backdrop-blur-sm">
        <Check className="h-3 w-3" strokeWidth={3} />
        Done{status.stars > 0 ? ` ★${status.stars}` : ''}
      </span>
    )
  }

  if (status.progressPercent !== null && status.progressPercent > 0) {
    return (
      <span className="inline-flex items-center rounded-full bg-accent/95 px-2.5 py-0.5 text-[11px] font-bold text-accent-foreground shadow-sm backdrop-blur-sm">
        {status.progressPercent}%
      </span>
    )
  }

  return null
}
