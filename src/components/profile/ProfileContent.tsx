'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Clock3, Flame, Heart, History, LogIn, Puzzle, Trophy } from 'lucide-react'
import { useAuth } from '@/components/auth/AuthProvider'
import { PuzzleCard } from '@/components/ui/PuzzleCard'
import { SafeImage } from '@/components/ui/SafeImage'
import { fetchUserFavorites, removeFavorite } from '@/lib/favorites'
import { fetchPuzzlesBySlugs, type PublicPuzzle } from '@/lib/data/public'
import { listPuzzleSaves, type PuzzleSaveSummary } from '@/lib/puzzle/storage/save-store'
import { getImage } from '@/lib/puzzle/storage/image-store'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'

interface UserStatsSummary {
  totalCompletions: number
  totalTimeSeconds: number
  perfectGames: number
  dailyCurrentStreak: number
  dailyMaxStreak: number
}

interface CompletedSessionItem {
  id: string
  pieceCount: number
  completionTime: number
  moves: number
  stars: number
  completedAt: string
  puzzleTitle: string
  puzzleSlug: string
  puzzleImage: string
}

interface InProgressCard extends PuzzleSaveSummary {
  title: string
  imageUrl: string
  href: string
  isCustom: boolean
}

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${secs}s`
  return `${secs}s`
}

export function ProfileContent() {
  const { user, loading: authLoading } = useAuth()
  const [activeTab, setActiveTab] = useState<'favorites' | 'progress' | 'history'>('favorites')
  const [favorites, setFavorites] = useState<PublicPuzzle[]>([])
  const [inProgress, setInProgress] = useState<InProgressCard[]>([])
  const [completions, setCompletions] = useState<CompletedSessionItem[]>([])
  const [stats, setStats] = useState<UserStatsSummary | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const objectUrls: string[] = []

    async function loadLocalSaves() {
      const saves = listPuzzleSaves()
      if (saves.length === 0) return []

      const slugById = new Map<string, { slug: string; dailyId: string | null }>()
      for (const save of saves) {
        if (save.puzzleId.startsWith('idb:')) continue
        const match = save.puzzleId.match(/^daily:([^:]+):(.+)$/)
        slugById.set(save.puzzleId, {
          slug: match?.[2] ?? save.puzzleId,
          dailyId: match?.[1] ?? null,
        })
      }

      const puzzles = slugById.size > 0
        ? await fetchPuzzlesBySlugs([...new Set([...slugById.values()].map((x) => x.slug))])
        : []
      const bySlug = new Map(puzzles.map((p) => [p.slug, p]))

      const cards: InProgressCard[] = []
      for (const save of saves) {
        if (save.puzzleId.startsWith('idb:')) {
          const key = save.puzzleId.slice(4)
          const img = await getImage(key)
          if (!img) continue
          const url = URL.createObjectURL(img.blob)
          objectUrls.push(url)
          cards.push({
            ...save,
            title: img.name ? img.name.replace(/\.[^/.]+$/, '') : 'My Puzzle',
            imageUrl: url,
            href: `/play/custom?img=${encodeURIComponent(key)}&pieces=${save.nop}`,
            isCustom: true,
          })
          continue
        }

        const meta = slugById.get(save.puzzleId)
        const p = meta ? bySlug.get(meta.slug) : undefined
        if (!meta || !p) continue
        cards.push({
          ...save,
          title: p.title,
          imageUrl: p.image_url,
          href: meta.dailyId
            ? `/play/${encodeURIComponent(meta.slug)}?pieces=${save.nop}&daily=${encodeURIComponent(meta.dailyId)}`
            : `/play/${encodeURIComponent(meta.slug)}?pieces=${save.nop}`,
          isCustom: false,
        })
      }
      return cards
    }

    async function loadProfile() {
      if (authLoading) return
      setLoading(true)

      const localCards = await loadLocalSaves()
      if (cancelled) return
      setInProgress(localCards)

      if (!user) {
        setFavorites([])
        setCompletions([])
        setStats(null)
        setActiveTab(localCards.length > 0 ? 'progress' : 'favorites')
        setLoading(false)
        return
      }

      try {
        const [favs, statsRes, sessionsRes] = await Promise.all([
          fetchUserFavorites(user.id),
          supabase
            .from('user_stats')
            .select('total_completions, total_time_seconds, perfect_games, daily_current_streak, daily_max_streak')
            .eq('user_id', user.id)
            .maybeSingle(),
          supabase
            .from('game_sessions')
            .select('id, piece_count, completion_time, moves, stars, completed_at, puzzles(title, slug, image_url)')
            .eq('user_id', user.id)
            .eq('status', 'completed')
            .order('completed_at', { ascending: false })
            .limit(20),
        ])

        if (cancelled) return
        setFavorites(favs)

        if (statsRes.data) {
          setStats({
            totalCompletions: statsRes.data.total_completions ?? 0,
            totalTimeSeconds: statsRes.data.total_time_seconds ?? 0,
            perfectGames: statsRes.data.perfect_games ?? 0,
            dailyCurrentStreak: statsRes.data.daily_current_streak ?? 0,
            dailyMaxStreak: statsRes.data.daily_max_streak ?? 0,
          })
        }

        const completedRows: CompletedSessionItem[] = []
        for (const row of sessionsRes.data ?? []) {
          const p = Array.isArray(row.puzzles) ? row.puzzles[0] : row.puzzles
          if (!p) continue
          completedRows.push({
            id: row.id,
            pieceCount: row.piece_count,
            completionTime: row.completion_time ?? 0,
            moves: row.moves ?? 0,
            stars: row.stars ?? 0,
            completedAt: row.completed_at ?? '',
            puzzleTitle: p.title,
            puzzleSlug: p.slug,
            puzzleImage: p.image_url,
          })
        }
        setCompletions(completedRows)
      } catch (err) {
        console.error('Failed to load profile data:', err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadProfile()

    return () => {
      cancelled = true
      for (const url of objectUrls) URL.revokeObjectURL(url)
    }
  }, [authLoading, user])

  const displayName = ['username', 'full_name', 'name', 'display_name']
    .map((key) => user?.user_metadata?.[key])
    .find((value): value is string => typeof value === 'string' && value.trim().length > 0)
    ?.trim()
    || user?.email?.split('@')[0]
    || 'Guest Player'

  const handleUnfavorite = async (puzzleId: string) => {
    if (!user) return
    setFavorites((prev) => prev.filter((item) => item.uuid !== puzzleId))
    try {
      await removeFavorite(user.id, puzzleId)
    } catch (err) {
      console.error('Failed to remove favorite:', err)
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto max-w-[1380px] px-4 pb-16 pt-8 sm:px-6 lg:px-8">
        <header className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="label-caps text-accent">Player Library</p>
              <h1 className="font-display mt-1 text-3xl font-semibold sm:text-4xl">
                {displayName}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {user
                  ? user.email
                  : 'Sign in to sync your favorites, completed puzzles, and daily challenge streak.'}
              </p>
            </div>
            {!user && !authLoading && (
              <Link href="/login?next=/profile" className="btn btn-primary btn-md shrink-0">
                <LogIn className="h-4 w-4" />
                Log in to sync
              </Link>
            )}
          </div>

          {user && stats && (
            <div className="mt-6 grid grid-cols-2 gap-4 border-t border-border pt-6 sm:grid-cols-4">
              <div className="rounded-xl bg-panel p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 text-primary" />
                  Completed
                </div>
                <p className="mt-1 text-2xl font-bold tabular-nums">{stats.totalCompletions}</p>
              </div>
              <div className="rounded-xl bg-panel p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <Clock3 className="h-4 w-4 text-primary" />
                  Time Played
                </div>
                <p className="mt-1 text-2xl font-bold tabular-nums">
                  {formatDuration(stats.totalTimeSeconds)}
                </p>
              </div>
              <div className="rounded-xl bg-panel p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <Flame className="h-4 w-4 text-accent" />
                  Daily Streak
                </div>
                <p className="mt-1 text-2xl font-bold tabular-nums">
                  {stats.dailyCurrentStreak} <span className="text-xs font-normal text-muted-foreground">(best {stats.dailyMaxStreak})</span>
                </p>
              </div>
              <div className="rounded-xl bg-panel p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <Trophy className="h-4 w-4 text-warning" />
                  3-Star Finishes
                </div>
                <p className="mt-1 text-2xl font-bold tabular-nums">{stats.perfectGames}</p>
              </div>
            </div>
          )}
        </header>

        <nav className="mt-8 inline-flex rounded-lg border border-border bg-card p-1 shadow-sm" aria-label="Library tabs">
          <button
            type="button"
            onClick={() => setActiveTab('favorites')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition',
              activeTab === 'favorites'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            )}
          >
            <Heart className="h-4 w-4" />
            Favorites ({favorites.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('progress')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition',
              activeTab === 'progress'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            )}
          >
            <Puzzle className="h-4 w-4" />
            In Progress ({inProgress.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition',
              activeTab === 'history'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            )}
          >
            <History className="h-4 w-4" />
            Completed ({completions.length})
          </button>
        </nav>

        <section className="mt-6">
          {loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="h-60 animate-pulse rounded-lg bg-secondary" />
              ))}
            </div>
          ) : activeTab === 'favorites' ? (
            !user ? (
              <div className="rounded-xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
                <Heart className="mx-auto h-10 w-10 text-accent" />
                <h2 className="font-display mt-4 text-2xl font-semibold">Save puzzles you love</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Log in to build your collection of favorite jigsaw puzzles.
                </p>
                <Link href="/login?next=/profile" className="btn btn-primary btn-md mt-5">
                  Log in
                </Link>
              </div>
            ) : favorites.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
                <Heart className="mx-auto h-10 w-10 text-muted-foreground" />
                <h2 className="font-display mt-4 text-2xl font-semibold">No favorites yet</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Tap the heart icon on any puzzle page to save it here.
                </p>
                <Link href="/categories" className="btn btn-primary btn-md mt-5">
                  Browse puzzles
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {favorites.map((puzzle) => (
                  <div key={puzzle.uuid} className="relative">
                    <PuzzleCard puzzle={puzzle} />
                    <button
                      type="button"
                      onClick={() => void handleUnfavorite(puzzle.uuid)}
                      aria-label={`Remove ${puzzle.title} from favorites`}
                      title="Remove from favorites"
                      className="absolute left-4 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-card/95 text-accent shadow-md transition hover:scale-105"
                    >
                      <Heart className="h-4 w-4 fill-current" />
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : activeTab === 'progress' ? (
            inProgress.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
                <Puzzle className="mx-auto h-10 w-10 text-muted-foreground" />
                <h2 className="font-display mt-4 text-2xl font-semibold">No unfinished puzzles</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Your in-progress puzzles in this browser will appear here automatically.
                </p>
                <Link href="/categories" className="btn btn-primary btn-md mt-5">
                  Start a puzzle
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {inProgress.map((item) => (
                  <Link
                    key={`${item.puzzleId}:${item.nop}`}
                    href={item.href}
                    className="group block border border-[#e7decb] bg-card p-2.5 shadow-sm transition hover:-translate-y-1 dark:border-[#3b3327]"
                  >
                    <div className="relative aspect-[1.55/1] overflow-hidden bg-muted">
                      <SafeImage
                        src={item.imageUrl}
                        alt={item.title}
                        fill
                        unoptimized={item.isCustom}
                        sizes="(max-width: 640px) 100vw, 25vw"
                        className="object-cover"
                      />
                      <span className="absolute right-2.5 top-2.5 rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
                        {item.progressPercent}%
                      </span>
                    </div>
                    <div className="px-1.5 pb-1.5 pt-3">
                      <h3 className="font-display truncate text-[19px] font-semibold text-foreground group-hover:text-accent">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {item.nop} pieces · {formatDuration(item.elapsed)} elapsed
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )
          ) : !user ? (
            <div className="rounded-xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
              <History className="mx-auto h-10 w-10 text-muted-foreground" />
              <h2 className="font-display mt-4 text-2xl font-semibold">Track your solved puzzles</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Log in to view your completion times and star ratings.
              </p>
              <Link href="/login?next=/profile" className="btn btn-primary btn-md mt-5">
                Log in
              </Link>
            </div>
          ) : completions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
              <Trophy className="mx-auto h-10 w-10 text-muted-foreground" />
              <h2 className="font-display mt-4 text-2xl font-semibold">No completed puzzles yet</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Finish your first puzzle while signed in to record it here.
              </p>
              <Link href="/categories" className="btn btn-primary btn-md mt-5">
                Browse puzzles
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {completions.map((item) => (
                <Link
                  key={item.id}
                  href={`/puzzle/${item.puzzleSlug}?pieces=${item.pieceCount}`}
                  className="flex items-center gap-4 rounded-xl border border-border bg-card p-3 transition hover:border-accent/50"
                >
                  <div className="relative h-20 w-28 shrink-0 overflow-hidden rounded-lg bg-muted">
                    <SafeImage
                      src={item.puzzleImage}
                      alt={item.puzzleTitle}
                      fill
                      sizes="112px"
                      className="object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display truncate text-lg font-semibold text-foreground">
                      {item.puzzleTitle}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.pieceCount} pieces · {formatDuration(item.completionTime)} · {item.moves} moves
                    </p>
                    <p className="mt-1 text-xs font-semibold text-accent">
                      {'★'.repeat(item.stars)}{'☆'.repeat(Math.max(0, 3 - item.stars))}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
