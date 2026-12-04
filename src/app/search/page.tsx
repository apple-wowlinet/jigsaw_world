'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Search, Frown, Sparkles, Clock, Filter, X, TrendingUp, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SafeImage } from '@/components/ui/SafeImage'
import { PuzzleStatusBadge } from '@/components/ui/PuzzleStatusBadge'
import { fetchPuzzles, type DisplayDifficulty, type PublicPuzzle } from '@/lib/data/public'
import { cn } from '@/lib/utils'

const popularSearches = ['mountain', 'ocean', 'forest', 'city', 'sunset', 'animals', 'flowers', 'space']
const RECENT_SEARCHES_KEY = 'jw:recent-searches'
const MAX_RECENT_SEARCHES = 8

type PieceFilter = 'any' | 'small' | 'medium' | 'large'
type SortOrder = 'plays' | 'rating' | 'newest'

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, MAX_RECENT_SEARCHES)
  } catch {
    return []
  }
}

function saveRecentSearch(term: string): string[] {
  const normalized = term.trim()
  if (!normalized) return loadRecentSearches()
  const next = [
    normalized,
    ...loadRecentSearches().filter((item) => item.toLowerCase() !== normalized.toLowerCase()),
  ].slice(0, MAX_RECENT_SEARCHES)
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  return next
}

function SearchContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const query = searchParams.get('q') || ''
  const [searchResults, setSearchResults] = useState<PublicPuzzle[]>([])
  const [loading, setLoading] = useState(Boolean(query.trim()))
  const [searchInput, setSearchInput] = useState(query)
  const [recentSearches, setRecentSearches] = useState<string[]>([])
  const [showFilters, setShowFilters] = useState(false)
  const [difficultyFilter, setDifficultyFilter] = useState<'All' | DisplayDifficulty>('All')
  const [pieceFilter, setPieceFilter] = useState<PieceFilter>('any')
  const [sortOrder, setSortOrder] = useState<SortOrder>('plays')

  // Load recent searches from localStorage after mount to avoid hydration mismatch.
  useEffect(() => {
    setRecentSearches(loadRecentSearches())
  }, [])

  // Sync input and record non-empty queries into recent searches.
  useEffect(() => {
    setSearchInput(query)
    if (query.trim()) {
      setRecentSearches(saveRecentSearch(query))
    }
  }, [query])

  useEffect(() => {
    let cancelled = false

    if (!query.trim()) {
      setSearchResults([])
      setLoading(false)
      return
    }

    setLoading(true)
    fetchPuzzles({ search: query, limit: 60, orderBy: 'plays' }).then((results) => {
      if (!cancelled) {
        setSearchResults(results)
        setLoading(false)
      }
    })

    return () => {
      cancelled = true
    }
  }, [query])

  const filteredResults = useMemo(() => {
    let items = searchResults
    if (difficultyFilter !== 'All') {
      items = items.filter((puzzle) => puzzle.difficulty === difficultyFilter)
    }
    if (pieceFilter === 'small') {
      items = items.filter((puzzle) => puzzle.piece_count <= 100)
    } else if (pieceFilter === 'medium') {
      items = items.filter((puzzle) => puzzle.piece_count > 100 && puzzle.piece_count <= 200)
    } else if (pieceFilter === 'large') {
      items = items.filter((puzzle) => puzzle.piece_count > 200)
    }

    const sorted = [...items]
    if (sortOrder === 'rating') {
      sorted.sort((a, b) => b.rating - a.rating || b.plays_count - a.plays_count)
    } else if (sortOrder === 'newest') {
      sorted.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    } else {
      sorted.sort((a, b) => b.plays_count - a.plays_count || b.rating - a.rating)
    }
    return sorted
  }, [searchResults, difficultyFilter, pieceFilter, sortOrder])

  const activeFilterCount =
    (difficultyFilter !== 'All' ? 1 : 0) +
    (pieceFilter !== 'any' ? 1 : 0) +
    (sortOrder !== 'plays' ? 1 : 0)

  const resetFilters = () => {
    setDifficultyFilter('All')
    setPieceFilter('any')
    setSortOrder('plays')
  }

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = searchInput.trim()
    if (trimmed) {
      setRecentSearches(saveRecentSearch(trimmed))
      router.push(`/search?q=${encodeURIComponent(trimmed)}`)
    }
  }

  const clearSearch = () => {
    setSearchInput('')
    router.replace('/search')
  }

  const clearRecentSearches = () => {
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY)
    } catch {
      /* ignore */
    }
    setRecentSearches([])
  }

  const getDifficultyStyle = (difficulty: string) => {
    switch (difficulty) {
      case 'Easy': return 'difficulty-easy'
      case 'Medium': return 'difficulty-medium'
      case 'Hard': return 'difficulty-hard'
      case 'Expert': return 'difficulty-expert'
      default: return 'bg-muted text-muted-foreground'
    }
  }

  const chipClass = 'inline-flex h-10 items-center gap-2 rounded-lg border border-[#ddd2ba] bg-panel px-4 text-xs font-semibold text-muted-foreground transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/50 hover:text-foreground dark:border-[#3b3327]'

  return (
    <div className="relative min-h-screen overflow-hidden bg-background text-foreground">
      {/* Gallery-wall backdrop: soft daylight from above */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[460px] bg-[radial-gradient(ellipse_at_50%_-10%,rgba(255,255,255,0.85),transparent_60%)] dark:bg-[radial-gradient(ellipse_at_50%_-10%,rgba(240,233,220,0.05),transparent_60%)]"
        aria-hidden="true"
      />

      {/* Search Header */}
      <section className="relative pt-12 pb-14">
        <div className="relative mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <div className="flex items-center justify-center gap-3">
              <span className="h-px w-10 bg-border" aria-hidden="true" />
              <p className="label-caps text-muted-foreground">Search the Collection</p>
              <span className="h-px w-10 bg-border" aria-hidden="true" />
            </div>

            <h1 className="font-display mt-5 text-[36px] font-semibold leading-[1.05] tracking-[-0.01em] text-foreground sm:text-[44px]">
              {query ? (
                <>
                  Results for <span className="italic text-accent">&ldquo;{query}&rdquo;</span>
                </>
              ) : (
                <>
                  Discover your next <span className="italic text-accent">puzzle</span>
                </>
              )}
            </h1>
            <p className="mt-3 text-[15px] text-muted-foreground">
              Find the perfect puzzle from our curated collection of puzzles
            </p>
          </div>

          <form onSubmit={handleSearch} className="relative z-10 mx-auto mt-9 max-w-2xl">
            <div className="flex h-[60px] items-center rounded-lg border border-[#e7decb] bg-card shadow-[0_18px_45px_-32px_rgba(80,60,25,0.5)] transition-all duration-300 focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15 dark:border-[#3b3327]">
              <Search className="ml-5 h-5 w-5 shrink-0 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search for puzzles..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search for puzzles"
                className="h-full min-w-0 flex-1 bg-transparent px-4 text-base text-foreground outline-none placeholder:text-muted-foreground/70"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Clear search"
                  className="mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <div className="shrink-0 p-1">
                <Button type="submit" size="lg">Search</Button>
              </div>
            </div>
          </form>

          {/* Recent & Popular Searches */}
          {!query && (
            <div className={cn('mt-12 grid gap-10 animate-fade-in', recentSearches.length > 0 && 'lg:grid-cols-2')}>
              {recentSearches.length > 0 && (
                <div>
                  <div className="mb-5 flex items-center gap-4">
                    <h2 className="label-caps shrink-0 text-foreground">Recent Searches</h2>
                    <span className="h-px flex-1 bg-[#ddd2ba] dark:bg-[#3b3327]" />
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-xs font-semibold text-muted-foreground transition-colors hover:text-accent"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {recentSearches.map((term) => (
                      <Link key={term} href={`/search?q=${encodeURIComponent(term)}`} className={chipClass}>
                        <Clock className="h-3.5 w-3.5" />
                        {term}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-5 flex items-center gap-5">
                  <h2 className="label-caps shrink-0 text-foreground">Popular Topics</h2>
                  <span className="h-px flex-1 bg-[#ddd2ba] dark:bg-[#3b3327]" />
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {popularSearches.map((term) => (
                    <Link key={term} href={`/search?q=${term}`} className={chipClass}>
                      <TrendingUp className="h-3.5 w-3.5 text-primary/70" />
                      {term}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Search Results */}
      <section className="pb-24">
        <div className="mx-auto max-w-[1380px] px-4 sm:px-6 lg:px-8">
          {loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="border border-[#e7decb] bg-card p-2.5 dark:border-[#3b3327]">
                  <div className="aspect-[1.55/1] animate-pulse bg-muted" />
                  <div className="px-1.5 pb-1.5 pt-3">
                    <div className="h-5 w-3/4 animate-pulse rounded bg-muted" />
                    <div className="mt-2.5 h-3.5 w-1/2 animate-pulse rounded bg-muted" />
                  </div>
                </div>
              ))}
            </div>
          ) : searchResults.length > 0 ? (
            <div className="animate-fade-in">
              {/* Results Header */}
              <div className="mb-4 flex flex-wrap items-center gap-4">
                <h2 className="label-caps shrink-0 text-foreground">Search Results</h2>
                <span className="hidden h-px flex-1 bg-[#ddd2ba] dark:bg-[#3b3327] sm:block" />
                <p className="ml-auto shrink-0 text-[13px] font-semibold text-muted-foreground">
                  {filteredResults.length} puzzle{filteredResults.length !== 1 ? 's' : ''} found
                </p>
                <Button
                  variant={showFilters || activeFilterCount > 0 ? 'default' : 'outline'}
                  size="sm"
                  aria-expanded={showFilters}
                  onClick={() => setShowFilters((v) => !v)}
                >
                  <Filter className="h-3.5 w-3.5" />
                  Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                </Button>
              </div>

              {/* Collapsible Filter Panel */}
              {showFilters && (
                <div className="mb-6 rounded-xl border border-[#e7decb] bg-card p-4 shadow-sm dark:border-[#3b3327]">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Difficulty:</span>
                      {(['All', 'Easy', 'Medium', 'Hard', 'Expert'] as const).map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => setDifficultyFilter(level)}
                          className={cn(
                            'rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors',
                            difficultyFilter === level
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground'
                          )}
                        >
                          {level}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                        <span>Pieces:</span>
                        <select
                          value={pieceFilter}
                          onChange={(e) => setPieceFilter(e.target.value as PieceFilter)}
                          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none focus:border-primary"
                        >
                          <option value="any">Any</option>
                          <option value="small">Up to 100</option>
                          <option value="medium">101–200</option>
                          <option value="large">201+</option>
                        </select>
                      </label>

                      <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                        <span>Sort:</span>
                        <select
                          value={sortOrder}
                          onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                          className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-semibold text-foreground outline-none focus:border-primary"
                        >
                          <option value="plays">Most Played</option>
                          <option value="rating">Highest Rated</option>
                          <option value="newest">Newest</option>
                        </select>
                      </label>

                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold text-accent hover:bg-accent-subtle"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Results Grid or Filter Empty State */}
              {filteredResults.length > 0 ? (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {filteredResults.map((puzzle, index) => (
                    <Link
                      key={puzzle.id}
                      href={`/puzzle/${puzzle.slug}`}
                      style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }}
                      className="group block animate-fade-in border border-[#e7decb] bg-card p-2.5 shadow-[0_10px_30px_-22px_rgba(80,60,25,0.4)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_20px_40px_-24px_rgba(80,60,25,0.5)] dark:border-[#3b3327]"
                    >
                      <div className="relative aspect-[1.55/1] overflow-hidden bg-muted">
                        <SafeImage
                          src={puzzle.image_url}
                          alt={puzzle.title}
                          fill
                          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                          className="object-cover transition duration-700 group-hover:scale-[1.04]"
                        />
                        <div className="absolute left-2.5 top-2.5">
                          <PuzzleStatusBadge puzzleUuid={puzzle.uuid} slug={puzzle.slug} />
                        </div>
                        <span
                          className={cn(
                            'absolute right-2.5 top-2.5 rounded-full px-2.5 py-0.5 text-xs font-semibold shadow-sm',
                            getDifficultyStyle(puzzle.difficulty)
                          )}
                        >
                          {puzzle.difficulty}
                        </span>
                      </div>
                      <div className="px-1.5 pb-1.5 pt-3">
                        <h3 className="font-display text-[19px] font-semibold leading-tight text-foreground transition-colors group-hover:text-accent">
                          {puzzle.title}
                        </h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {puzzle.piece_count} pcs
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border bg-card/60 py-14 text-center">
                  <p className="font-display text-xl font-semibold text-foreground">
                    No matching puzzles with these filters
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Try adjusting difficulty or piece count to see all {searchResults.length} results.
                  </p>
                  <Button variant="outline" size="sm" onClick={resetFilters} className="mt-4">
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset filters
                  </Button>
                </div>
              )}
            </div>
          ) : query ? (
            <div className="animate-fade-in py-16 text-center">
              <div className="mx-auto max-w-md">
                <div className="mx-auto grid h-20 w-20 place-items-center rounded-full border border-[#d8cbb0] bg-panel dark:border-[#3b3327]">
                  <Frown className="h-9 w-9 text-muted-foreground" />
                </div>
                <h3 className="font-display mt-6 text-[26px] font-semibold text-foreground">
                  No puzzles found
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  We couldn&rsquo;t find anything matching &ldquo;
                  <span className="font-medium text-foreground">{query}</span>&rdquo;.
                  Try searching for something else or browse a popular topic.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                  {popularSearches.slice(0, 5).map((suggestion) => (
                    <Link key={suggestion} href={`/search?q=${suggestion}`} className={chipClass}>
                      <TrendingUp className="h-3.5 w-3.5 text-primary/70" />
                      {suggestion}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="animate-fade-in py-16 text-center">
              <div className="mx-auto max-w-md">
                <div className="mx-auto grid h-20 w-20 place-items-center rounded-full border border-[#d8cbb0] bg-panel dark:border-[#3b3327]">
                  <Sparkles className="h-8 w-8 text-primary" />
                </div>
                <h3 className="font-display mt-6 text-[26px] font-semibold text-foreground">
                  Start your puzzle journey
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Enter a search term above to explore our collection,
                  <br />
                  or try one of the popular topics.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

export default function SearchPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary border-t-transparent" />
      </div>
    }>
      <SearchContent />
    </Suspense>
  )
}
