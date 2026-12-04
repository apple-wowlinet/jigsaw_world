'use client'

import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/components/auth/AuthProvider'
import { supabase } from '@/lib/supabase'
import { listPuzzleSaves } from '@/lib/puzzle/storage/save-store'
import { PuzzleStatusContext } from './puzzle-status-context'

function buildLocalProgressMap(): Map<string, number> {
  const map = new Map<string, number>()
  for (const save of listPuzzleSaves()) {
    if (save.puzzleId.startsWith('idb:') || save.progressPercent <= 0) continue
    const dailyMatch = save.puzzleId.match(/^daily:[^:]+:(.+)$/)
    const slug = dailyMatch?.[1] ?? save.puzzleId
    const prev = map.get(slug) ?? 0
    if (save.progressPercent > prev) {
      map.set(slug, save.progressPercent)
    }
  }
  return map
}

export function PuzzleStatusProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth()
  const [progressBySlug, setProgressBySlug] = useState<Map<string, number>>(() => new Map())
  const [completedByPuzzleId, setCompletedByPuzzleId] = useState<Map<string, number>>(() => new Map())

  useEffect(() => {
    const refreshLocal = () => setProgressBySlug(buildLocalProgressMap())
    refreshLocal()

    window.addEventListener('jw:saves-changed', refreshLocal)
    window.addEventListener('storage', refreshLocal)
    return () => {
      window.removeEventListener('jw:saves-changed', refreshLocal)
      window.removeEventListener('storage', refreshLocal)
    }
  }, [])

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      setCompletedByPuzzleId(new Map())
      return
    }

    let cancelled = false
    supabase
      .from('user_best_records')
      .select('puzzle_id, best_stars')
      .eq('user_id', user.id)
      .then(({ data, error }) => {
        if (cancelled || error || !data) return
        const next = new Map<string, number>()
        for (const row of data) {
          const prev = next.get(row.puzzle_id) ?? 0
          const stars = typeof row.best_stars === 'number' ? row.best_stars : 0
          if (!next.has(row.puzzle_id) || stars > prev) {
            next.set(row.puzzle_id, stars)
          }
        }
        setCompletedByPuzzleId(next)
      })

    return () => {
      cancelled = true
    }
  }, [authLoading, user])

  const value = useMemo(
    () => ({ completedByPuzzleId, progressBySlug }),
    [completedByPuzzleId, progressBySlug]
  )

  return (
    <PuzzleStatusContext.Provider value={value}>
      {children}
    </PuzzleStatusContext.Provider>
  )
}
