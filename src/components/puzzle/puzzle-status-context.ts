'use client'

import { createContext, useContext } from 'react'

export interface PuzzleStatusInfo {
  completed: boolean
  stars: number
  progressPercent: number | null
}

export interface PuzzleStatusContextValue {
  completedByPuzzleId: Map<string, number>
  progressBySlug: Map<string, number>
}

export const PuzzleStatusContext = createContext<PuzzleStatusContextValue | null>(null)

const EMPTY_STATUS: PuzzleStatusInfo = {
  completed: false,
  stars: 0,
  progressPercent: null,
}

export function usePuzzleStatus(puzzleUuid?: string, slug?: string): PuzzleStatusInfo {
  const ctx = useContext(PuzzleStatusContext)
  if (!ctx) return EMPTY_STATUS

  const bestStars = puzzleUuid ? ctx.completedByPuzzleId.get(puzzleUuid) : undefined
  if (bestStars !== undefined) {
    return {
      completed: true,
      stars: bestStars,
      progressPercent: 100,
    }
  }

  const progress = slug ? ctx.progressBySlug.get(slug) ?? null : null
  if (progress !== null && progress > 0) {
    return {
      completed: false,
      stars: 0,
      progressPercent: progress,
    }
  }

  return EMPTY_STATUS
}
