import 'server-only'

import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import {
  fetchCategories,
  fetchCategoryPuzzlePage,
  fetchDailyHistory,
  fetchDailyPuzzle,
  fetchPuzzleBySlug,
  fetchPuzzles,
  fetchThemes,
} from './public'
import { fetchCatalogue, readWithRetry } from './read-with-retry'

// Public catalogue reads never inherit a visitor's cookies or auth session.
const client = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchCatalogue },
  },
)
const readOptions = { client, strict: true }
const lifetime = { revalidate: 1800 }

export const getCategories = cache(unstable_cache(
  () => readWithRetry(() => fetchCategories(undefined, readOptions), 'categories'), ['public-categories-v1'], lifetime,
))

export const getHomePuzzles = unstable_cache(
  () => readWithRetry(() => fetchPuzzles({ limit: 24, orderBy: 'featured' }, readOptions), 'home-puzzles'),
  ['home-puzzles-v2'], lifetime,
)

// Date is an argument so yesterday's entry can never serve today's request.
export const getDailyPuzzle = unstable_cache(
  (date: string) => readWithRetry(() => fetchDailyPuzzle(date, readOptions), 'daily-puzzle'), ['daily-puzzle-v1'], lifetime,
)

export const getDailyHistory = unstable_cache(
  (limit: number, today: string) => readWithRetry(() => fetchDailyHistory(limit, { ...readOptions, today }), 'daily-history'),
  ['daily-history-v1'], lifetime,
)

export const getPuzzleBySlug = cache(unstable_cache(
  (slug: string) => readWithRetry(() => fetchPuzzleBySlug(slug, readOptions), 'puzzle-detail'),
  ['puzzle-detail-v1'], lifetime,
))

export const getRelatedPuzzles = unstable_cache(
  (categorySlug: string) => readWithRetry(
    () => fetchPuzzles({ categorySlug, limit: 5, orderBy: 'rating' }, readOptions),
    'related-puzzles'
  ),
  ['related-puzzles-v1'], lifetime,
)

export const getThemes = unstable_cache(
  () => readWithRetry(() => fetchThemes(readOptions), 'themes'),
  ['public-themes-v1'], lifetime,
)

export const getCategoryPuzzlePage = unstable_cache(
  (options: Parameters<typeof fetchCategoryPuzzlePage>[0]) => readWithRetry(() => fetchCategoryPuzzlePage(options, readOptions), 'category-puzzles'),
  ['category-puzzles-v1'], lifetime,
)

export type ExploreMode = 'weekly' | 'all-time' | 'trending'
export const getExplorePuzzles = unstable_cache(
  (mode: ExploreMode) => readWithRetry(() => fetchPuzzles({
    limit: 96,
    orderBy: mode === 'weekly' ? 'weekly' : mode === 'trending' ? 'editor' : 'plays',
  }, readOptions), 'explore-puzzles'),
  ['explore-puzzles-v1'], lifetime,
)
