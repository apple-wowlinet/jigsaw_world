import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import type { PublicTheme } from '@/lib/data/theme-catalogue'

export type { PublicTheme } from '@/lib/data/theme-catalogue'

export type DisplayDifficulty = 'Easy' | 'Medium' | 'Hard' | 'Expert'

export interface PublicCategory {
  id: string
  name: string
  slug: string
  description: string
  image_url: string
  icon: string
  color: string
  dark_color: string
  puzzle_count: number
  updated_at?: string
  seo_title?: string
  seo_description?: string
  og_image_url?: string
  parent_id?: string | null
  parent_slug?: string | null
}

export interface PublicPuzzle {
  id: string
  uuid: string
  title: string
  slug: string
  image_url: string
  description: string
  piece_count: number
  difficulty: DisplayDifficulty
  plays_count: number
  weekly_plays_count: number
  completions_count: number
  rating: number
  created_at: string
  updated_at: string
  category: string
  category_slug: string
}

export type CategoryPuzzleSort = 'popular' | 'rating' | 'newest' | 'pieces'

export interface CategoryPuzzlePage {
  puzzles: PublicPuzzle[]
  categoryTotal: number
  filteredTotal: number
}

export interface PublicPuzzleLeaderboardEntry {
  rank: number
  userId: string
  username: string
  avatarUrl: string | null
  timeSeconds: number
}

export interface DailyPuzzle extends PublicPuzzle {
  challenge_id: string
  challenge_date: string
  challenge_title: string
}

export interface DailyChallengeParticipation {
  challengeId: string
  challengeDate: string
  isCompleted: boolean
  progressPercent: number
  completionTime: number | null
}

export interface DailyChallengeProgress {
  currentStreak: number
  maxStreak: number
  completedThisMonth: number
  participations: Record<string, DailyChallengeParticipation>
}

interface CategoryRelation {
  name?: string | null
  slug?: string | null
}

interface PublicCategoryRow {
  id: string
  name: string
  slug: string
  description: string | null
  image_url: string | null
  icon: string | null
  color: string | null
  dark_color: string | null
  puzzle_count: number | null
  updated_at: string | null
  seo_title: string | null
  seo_description: string | null
  og_image_url: string | null
  parent_id?: string | null
}

interface PublicThemeRow {
  id: string
  name: string
  slug: string
  description: string | null
  emoji: string | null
  image_url: string | null
  sort_order: number | null
  is_featured: boolean | null
  updated_at: string | null
}

interface PublicCategoryCountRow {
  slug: string
  puzzle_count: number | string
}

interface CategoryPuzzleCountRow {
  category_total: number | string
  filtered_total: number | string
}

interface CategoryPuzzleRow {
  id: string
  title: string
  slug: string
  image_url: string
  description: string | null
  piece_count: number | null
  difficulty: string | null
  plays_count: number | null
  weekly_plays_count: number | null
  completions_count: number | null
  rating: number | string | null
  created_at: string | null
  updated_at: string | null
  category_name: string | null
  category_slug: string | null
}

interface PuzzleRow {
  id: string
  title: string
  slug: string
  image_url: string
  description: string | null
  piece_count: number | null
  difficulty: string | null
  plays_count: number | null
  weekly_plays_count?: number | null
  completions_count: number | null
  rating: number | string | null
  created_at: string | null
  updated_at: string | null
  categories?: CategoryRelation | CategoryRelation[] | null
}

interface DailyChallengeRow {
  id: string
  challenge_date: string
  title: string | null
  description: string | null
  puzzles?: PuzzleRow | PuzzleRow[] | null
}

interface DailyParticipationRow {
  daily_challenge_id: string
  completion_time: number | null
  is_completed: boolean
  progress_percent?: number | null
  daily_challenges?: {
    challenge_date?: string | null
  } | Array<{
    challenge_date?: string | null
  }> | null
}

interface PuzzleLeaderboardRow {
  rank: number | string
  user_id: string
  username: string | null
  avatar_url: string | null
  score_value: number | string
}

const PUZZLE_SELECT = `
  id,
  title,
  slug,
  image_url,
  description,
  piece_count,
  difficulty,
  plays_count,
  weekly_plays_count,
  completions_count,
  rating,
  created_at,
  updated_at,
  categories:categories!puzzles_category_id_fkey(name, slug)
`

const PUZZLE_SELECT_WITHOUT_WEEKLY = `
  id,
  title,
  slug,
  image_url,
  description,
  piece_count,
  difficulty,
  plays_count,
  completions_count,
  rating,
  created_at,
  updated_at,
  categories:categories!puzzles_category_id_fkey(name, slug)
`

function getFirst<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null
  }

  return value ?? null
}

export function toDisplayDifficulty(value: string | null | undefined): DisplayDifficulty {
  if (value === 'easy') return 'Easy'
  if (value === 'medium') return 'Medium'
  if (value === 'expert') return 'Expert'
  return 'Hard'
}

export function mapPuzzle(row: PuzzleRow): PublicPuzzle {
  const category = getFirst(row.categories)

  return {
    id: row.slug,
    uuid: row.id,
    title: row.title,
    slug: row.slug,
    image_url: row.image_url,
    description: row.description ?? '',
    piece_count: row.piece_count ?? 100,
    difficulty: toDisplayDifficulty(row.difficulty),
    plays_count: row.plays_count ?? 0,
    weekly_plays_count: row.weekly_plays_count ?? row.plays_count ?? 0,
    completions_count: row.completions_count ?? 0,
    rating: Number(row.rating ?? 0),
    created_at: row.created_at ?? new Date(0).toISOString(),
    updated_at: row.updated_at ?? row.created_at ?? new Date(0).toISOString(),
    category: category?.name ?? 'Uncategorized',
    category_slug: category?.slug ?? 'uncategorized',
  }
}

interface PublicReadOptions {
  client?: SupabaseClient
  strict?: boolean
}

export async function fetchCategories(limit?: number, { client = supabase, strict = false }: PublicReadOptions = {}): Promise<PublicCategory[]> {
  const selectCategories = (includeParent: boolean) => {
    let query = client
      .from('categories')
      .select(`id, name, slug, description, image_url, icon, color, dark_color, puzzle_count, updated_at, seo_title, seo_description, og_image_url${includeParent ? ', parent_id' : ''}`)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })

    if (limit) {
      query = query.limit(limit)
    }

    return query
  }

  const [categoryResult, countResult] = await Promise.all([
    selectCategories(true),
    client.rpc('get_public_category_counts'),
  ])
  let { data, error } = categoryResult

  // Keep the frontend compatible with databases that have not applied the
  // optional category-hierarchy migration yet.
  if (error?.message.toLowerCase().includes('parent_id')) {
    const fallback = await selectCategories(false)
    data = fallback.data
    error = fallback.error
  }

  if (error) {
    if (strict) throw error
    console.error('Failed to fetch categories:', error.message)
    return []
  }

  const rows = (data ?? []) as unknown as PublicCategoryRow[]
  const slugById = new Map(rows.map((category) => [category.id, category.slug]))
  const countRows = (countResult.data ?? []) as PublicCategoryCountRow[]
  const countBySlug = new Map(
    countRows.map((row) => [row.slug, Number(row.puzzle_count)])
  )

  if (
    countResult.error
    && countResult.error.code !== 'PGRST202'
    && countResult.error.code !== '42883'
  ) {
    if (strict) throw countResult.error
    console.error('Failed to fetch category counts:', countResult.error.message)
  }

  return rows.map((category) => {
    const parentId = 'parent_id' in category
      ? (category.parent_id as string | null)
      : null

    return {
      id: category.id,
      name: category.name,
      slug: category.slug,
      description: category.description ?? '',
      image_url: category.image_url ?? '',
      icon: category.icon ?? 'grid',
      color: category.color ?? '#3b82f6',
      dark_color: category.dark_color ?? category.color ?? '#60a5fa',
      puzzle_count: countBySlug.get(category.slug) ?? category.puzzle_count ?? 0,
      updated_at: category.updated_at ?? undefined,
      seo_title: category.seo_title ?? undefined,
      seo_description: category.seo_description ?? undefined,
      og_image_url: category.og_image_url ?? undefined,
      parent_id: parentId,
      parent_slug: parentId ? slugById.get(parentId) ?? null : null,
    }
  })
}

export async function fetchCategoryPuzzlePage(options: {
  categorySlug: string
  difficulty?: DisplayDifficulty
  minPieces?: number
  maxPieces?: number
  sort?: CategoryPuzzleSort
  limit?: number
  offset?: number
}, { client = supabase }: PublicReadOptions = {}): Promise<CategoryPuzzlePage> {
  const parameters = {
    p_category_slug: options.categorySlug,
    p_difficulty: options.difficulty?.toLowerCase() ?? null,
    p_min_pieces: options.minPieces ?? null,
    p_max_pieces: options.maxPieces ?? null,
  }

  const [puzzlesResult, countsResult] = await Promise.all([
    client.rpc('get_public_category_puzzles', {
      ...parameters,
      p_sort: options.sort ?? 'popular',
      p_limit: options.limit ?? 24,
      p_offset: options.offset ?? 0,
    }),
    client.rpc('get_public_category_puzzle_counts', parameters),
  ])

  if (puzzlesResult.error) {
    throw new Error(`Failed to fetch category puzzles: ${puzzlesResult.error.message}`, { cause: puzzlesResult.error })
  }

  if (countsResult.error) {
    throw new Error(`Failed to count category puzzles: ${countsResult.error.message}`, { cause: countsResult.error })
  }

  const puzzles = ((puzzlesResult.data ?? []) as CategoryPuzzleRow[]).map(
    (row) => mapPuzzle({
      ...row,
      categories: {
        name: row.category_name ?? 'Uncategorized',
        slug: row.category_slug ?? 'uncategorized',
      },
    })
  )
  const counts = ((countsResult.data ?? []) as CategoryPuzzleCountRow[])[0]

  return {
    puzzles,
    categoryTotal: Number(counts?.category_total ?? 0),
    filteredTotal: Number(counts?.filtered_total ?? 0),
  }
}

export function sanitizeSearchTerm(raw: string | undefined): string {
  if (!raw) return ''
  return raw
    .trim()
    .replace(/[(),]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_')
}

export async function fetchThemes({ client = supabase, strict = false }: PublicReadOptions = {}): Promise<PublicTheme[]> {
  const themesResult = await client
    .from('themes')
    .select('id, name, slug, description, emoji, image_url, sort_order, is_featured, updated_at')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })

  if (themesResult.error) {
    if (strict && themesResult.error.code !== '42P01') throw themesResult.error
    if (themesResult.error.code !== '42P01') {
      console.error('Failed to fetch themes:', themesResult.error.message)
    }
    return []
  }

  const counts: Record<string, number> = {}
  const pageSize = 1000
  for (let from = 0; ; from += pageSize) {
    const relationsResult = await client
      .from('puzzle_themes')
      .select('theme_id')
      .range(from, from + pageSize - 1)

    if (relationsResult.error) {
      if (strict && relationsResult.error.code !== '42P01') throw relationsResult.error
      if (relationsResult.error.code !== '42P01') {
        console.error('Failed to fetch theme relations:', relationsResult.error.message)
      }
      break
    }

    const rows = relationsResult.data ?? []
    for (const relation of rows) {
      counts[relation.theme_id] = (counts[relation.theme_id] ?? 0) + 1
    }
    if (rows.length < pageSize) break
  }

  return ((themesResult.data ?? []) as PublicThemeRow[]).map((theme) => ({
    id: theme.id,
    name: theme.name,
    slug: theme.slug,
    description: theme.description ?? '',
    emoji: theme.emoji ?? '🧩',
    image_url: theme.image_url ?? '',
    puzzle_count: counts[theme.id] ?? 0,
    sort_order: theme.sort_order ?? 0,
    is_featured: theme.is_featured ?? false,
    updated_at: theme.updated_at ?? undefined,
    fallback_category_slugs: [],
    fallback_search: theme.name,
  }))
}

export async function fetchPuzzles(options: {
  limit?: number
  categorySlug?: string
  categorySlugs?: string[]
  search?: string
  orderBy?: 'featured' | 'plays' | 'rating' | 'recent' | 'editor' | 'weekly'
} = {}, { client = supabase, strict = false }: PublicReadOptions = {}): Promise<PublicPuzzle[]> {
  const publishedBefore = new Date().toISOString()
  const runQuery = (select: string, orderBy = options.orderBy) => {
    const selectWithCategoryRelation = requestedCategorySlugs.length
      ? `${select}, puzzle_categories!inner(category_id)`
      : select
    let query = client
      .from('puzzles')
      .select(selectWithCategoryRelation)
      .eq('is_active', true)
      .not('publish_at', 'is', null)
      .lte('publish_at', publishedBefore)

    if (requestedCategorySlugs.length) {
      query = query.in('puzzle_categories.category_id', categoryIds)
    }

    if (search) {
      query = query.or(`title.ilike.%${search}%,description.ilike.%${search}%`)
    }

    switch (orderBy) {
      case 'featured':
        query = query.order('is_featured', { ascending: false }).order('editor_score', { ascending: false })
        break
      case 'rating':
        query = query.order('rating', { ascending: false }).order('plays_count', { ascending: false })
        break
      case 'recent':
        query = query.order('publish_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })
        break
      case 'editor':
        query = query.order('editor_score', { ascending: false }).order('rating', { ascending: false })
        break
      case 'weekly':
        query = query.order('weekly_plays_count', { ascending: false }).order('plays_count', { ascending: false })
        break
      case 'plays':
      default:
        query = query.order('plays_count', { ascending: false }).order('rating', { ascending: false })
        break
    }

    if (options.limit) {
      query = query.limit(options.limit)
    }

    return query
  }

  const requestedCategorySlugs = options.categorySlugs?.length
    ? [...new Set(options.categorySlugs)]
    : options.categorySlug
      ? [options.categorySlug]
      : []

  let categoryIds: string[] = []
  if (requestedCategorySlugs.length) {
    const { data: categories, error: categoryError } = await client
      .from('categories')
      .select('id')
      .in('slug', requestedCategorySlugs)

    if (categoryError || !categories?.length) {
      if (strict && categoryError) throw categoryError
      if (categoryError) console.error('Failed to fetch category:', categoryError.message)
      return []
    }

    categoryIds = categories.map((category) => category.id)
  }

  const search = sanitizeSearchTerm(options.search)

  let { data, error } = await runQuery(PUZZLE_SELECT)

  if (error?.message.toLowerCase().includes('weekly_plays_count')) {
    const fallback = await runQuery(
      PUZZLE_SELECT_WITHOUT_WEEKLY,
      options.orderBy === 'weekly' ? 'plays' : options.orderBy
    )
    data = fallback.data
    error = fallback.error
  }

  if (error) {
    if (strict) throw error
    console.error('Failed to fetch puzzles:', error.message)
    return []
  }

  return ((data ?? []) as unknown as PuzzleRow[]).map(mapPuzzle)
}

export async function fetchPuzzlesByThemeSlug(
  slug: string
): Promise<PublicPuzzle[]> {
  const publishedBefore = new Date().toISOString()
  const { data: theme, error: themeError } = await supabase
    .from('themes')
    .select('id')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()

  if (themeError || !theme) {
    if (themeError && themeError.code !== '42P01') {
      console.error('Failed to fetch theme:', themeError.message)
    }
    return []
  }

  const { data: relations, error: relationsError } = await supabase
    .from('puzzle_themes')
    .select('puzzle_id, sort_order')
    .eq('theme_id', theme.id)
    .order('sort_order', { ascending: true })
    .limit(500)

  if (relationsError || !relations?.length) {
    if (relationsError && relationsError.code !== '42P01') {
      console.error('Failed to fetch theme puzzles:', relationsError.message)
    }
    return []
  }

  const puzzleIds = relations.map((relation) => relation.puzzle_id)
  let { data, error } = await supabase
    .from('puzzles')
    .select(PUZZLE_SELECT)
    .in('id', puzzleIds)
    .eq('is_active', true)
    .not('publish_at', 'is', null)
    .lte('publish_at', publishedBefore)

  if (error?.message.toLowerCase().includes('weekly_plays_count')) {
    const fallback = await supabase
      .from('puzzles')
      .select(PUZZLE_SELECT_WITHOUT_WEEKLY)
      .in('id', puzzleIds)
      .eq('is_active', true)
      .not('publish_at', 'is', null)
      .lte('publish_at', publishedBefore)
    data = fallback.data as typeof data
    error = fallback.error
  }

  if (error) {
    console.error('Failed to fetch theme puzzles:', error.message)
    return []
  }

  const order = new Map(puzzleIds.map((id, index) => [id, index]))
  return ((data ?? []) as unknown as PuzzleRow[])
    .map(mapPuzzle)
    .sort((a, b) => (order.get(a.uuid) ?? 0) - (order.get(b.uuid) ?? 0))
}

export async function fetchPuzzlesBySlugs(
  slugs: string[],
  { client = supabase }: PublicReadOptions = {}
): Promise<PublicPuzzle[]> {
  const uniqueSlugs = [...new Set(slugs.map((s) => s.trim()).filter(Boolean))]
  if (uniqueSlugs.length === 0) return []

  const publishedBefore = new Date().toISOString()
  let { data, error } = await client
    .from('puzzles')
    .select(PUZZLE_SELECT)
    .in('slug', uniqueSlugs)
    .eq('is_active', true)
    .not('publish_at', 'is', null)
    .lte('publish_at', publishedBefore)

  if (error?.message.toLowerCase().includes('weekly_plays_count')) {
    const fallback = await client
      .from('puzzles')
      .select(PUZZLE_SELECT_WITHOUT_WEEKLY)
      .in('slug', uniqueSlugs)
      .eq('is_active', true)
      .not('publish_at', 'is', null)
      .lte('publish_at', publishedBefore)
    data = fallback.data as typeof data
    error = fallback.error
  }

  if (error) {
    console.error('Failed to fetch puzzles by slugs:', error.message)
    return []
  }

  return ((data ?? []) as unknown as PuzzleRow[]).map(mapPuzzle)
}

export interface SitemapPuzzleEntry {
  slug: string
  image_url: string
  updated_at: string
}

export async function fetchAllSitemapPuzzles(
  { client = supabase }: PublicReadOptions = {}
): Promise<SitemapPuzzleEntry[]> {
  const publishedBefore = new Date().toISOString()
  const entries: SitemapPuzzleEntry[] = []
  const pageSize = 1000

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await client
      .from('puzzles')
      .select('slug, image_url, updated_at, created_at')
      .eq('is_active', true)
      .not('publish_at', 'is', null)
      .lte('publish_at', publishedBefore)
      .order('publish_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1)

    if (error) {
      console.error('Failed to fetch sitemap puzzles:', error.message)
      break
    }

    const rows = (data ?? []) as Array<{
      slug: string
      image_url: string
      updated_at: string | null
      created_at: string | null
    }>
    for (const row of rows) {
      entries.push({
        slug: row.slug,
        image_url: row.image_url,
        updated_at: row.updated_at ?? row.created_at ?? new Date(0).toISOString(),
      })
    }

    if (rows.length < pageSize) break
  }

  return entries
}

export async function fetchPuzzleBySlug(
  slug: string,
  { client = supabase, strict = false }: PublicReadOptions = {}
): Promise<PublicPuzzle | null> {
  const publishedBefore = new Date().toISOString()
  let { data, error } = await client
    .from('puzzles')
    .select(PUZZLE_SELECT)
    .eq('slug', slug)
    .eq('is_active', true)
    .not('publish_at', 'is', null)
    .lte('publish_at', publishedBefore)
    .maybeSingle()

  if (error?.message.toLowerCase().includes('weekly_plays_count')) {
    const fallback = await client
      .from('puzzles')
      .select(PUZZLE_SELECT_WITHOUT_WEEKLY)
      .eq('slug', slug)
      .eq('is_active', true)
      .not('publish_at', 'is', null)
      .lte('publish_at', publishedBefore)
      .maybeSingle()
    data = fallback.data as typeof data
    error = fallback.error
  }

  if (error) {
    if (strict) throw error
    console.error('Failed to fetch puzzle:', error.message)
    return null
  }

  return data ? mapPuzzle(data as unknown as PuzzleRow) : null
}

export async function fetchPuzzleLeaderboard(
  puzzleId: string,
  pieceCount: number,
  limit = 5
): Promise<PublicPuzzleLeaderboardEntry[]> {
  const { data, error } = await supabase.rpc('get_puzzle_leaderboard', {
    p_puzzle_id: puzzleId,
    p_piece_count: pieceCount,
    p_limit: limit,
  })

  if (error) {
    console.error('Failed to fetch puzzle leaderboard:', error.message)
    throw error
  }

  return ((data ?? []) as PuzzleLeaderboardRow[]).map((entry) => ({
    rank: Number(entry.rank),
    userId: entry.user_id,
    username: entry.username?.trim() || `Player ${entry.user_id.slice(0, 8)}`,
    avatarUrl: entry.avatar_url?.trim() || null,
    timeSeconds: Number(entry.score_value),
  }))
}

export async function fetchDailyPuzzle(today = new Date().toISOString().slice(0, 10), { client = supabase, strict = false }: PublicReadOptions = {}): Promise<DailyPuzzle | null> {
  const { data, error } = await client
    .from('daily_challenges')
    .select(`id, challenge_date, title, description, puzzles(${PUZZLE_SELECT_WITHOUT_WEEKLY})`)
    .eq('challenge_date', today)
    .limit(1)
    .maybeSingle()

  if (error) {
    if (strict) throw error
    console.error('Failed to fetch daily puzzle:', error.message)
    return null
  }

  const row = data as DailyChallengeRow | null
  const puzzle = getFirst(row?.puzzles)
  if (!row || !puzzle) return null

  return {
    ...mapPuzzle(puzzle),
    challenge_id: row.id,
    challenge_date: row.challenge_date,
    challenge_title: row.title ?? puzzle.title,
    description: row.description ?? puzzle.description ?? '',
  }
}

export async function fetchDailyHistory(
  limit = 12,
  { client = supabase, strict = false, today = new Date().toISOString().slice(0, 10) }: PublicReadOptions & { today?: string } = {}
): Promise<DailyPuzzle[]> {
  const { data, error } = await client
    .from('daily_challenges')
    .select(`id, challenge_date, title, description, puzzles(${PUZZLE_SELECT_WITHOUT_WEEKLY})`)
    .lte('challenge_date', today)
    .order('challenge_date', { ascending: false })
    .limit(limit)

  if (error) {
    if (strict) throw error
    console.error('Failed to fetch daily history:', error.message)
    return []
  }

  return ((data ?? []) as DailyChallengeRow[])
    .map((row) => {
      const puzzle = getFirst(row.puzzles)
      if (!puzzle) return null

      return {
        ...mapPuzzle(puzzle),
        challenge_id: row.id,
        challenge_date: row.challenge_date,
        challenge_title: row.title ?? puzzle.title,
        description: row.description ?? puzzle.description ?? '',
        created_at: row.challenge_date,
      }
    })
    .filter((puzzle): puzzle is DailyPuzzle => puzzle !== null)
}

export async function fetchDailyChallengeProgress(
  userId: string,
  monthStart: string
): Promise<DailyChallengeProgress> {
  const emptyProgress: DailyChallengeProgress = {
    currentStreak: 0,
    maxStreak: 0,
    completedThisMonth: 0,
    participations: {},
  }

  const selectParticipations = (includeProgress: boolean) =>
    supabase
      .from('daily_challenge_participations')
      .select(`
        daily_challenge_id,
        completion_time,
        is_completed,
        ${includeProgress ? 'progress_percent,' : ''}
        daily_challenges!inner(challenge_date)
      `)
      .eq('user_id', userId)
      .gte('daily_challenges.challenge_date', monthStart)
      .order('participated_at', { ascending: false })

  const [statsResult, initialParticipationsResult] = await Promise.all([
    supabase
      .from('user_stats')
      .select('daily_current_streak, daily_max_streak')
      .eq('user_id', userId)
      .maybeSingle(),
    selectParticipations(true),
  ])

  let participationsData = initialParticipationsResult.data
  let participationsError = initialParticipationsResult.error

  if (participationsError?.message.toLowerCase().includes('progress_percent')) {
    const fallback = await selectParticipations(false)
    participationsData = fallback.data
    participationsError = fallback.error
  }

  if (participationsError) {
    console.error(
      'Failed to fetch daily challenge progress:',
      participationsError.message
    )
    return emptyProgress
  }

  if (statsResult.error) {
    console.error('Failed to fetch daily streak:', statsResult.error.message)
  }

  const participations = (
    (participationsData ?? []) as unknown as DailyParticipationRow[]
  ).reduce<Record<string, DailyChallengeParticipation>>((result, row) => {
    const challenge = getFirst(row.daily_challenges)
    const challengeDate = challenge?.challenge_date ?? ''
    const progressPercent = row.is_completed
      ? 100
      : Math.min(99, Math.max(0, row.progress_percent ?? 0))

    result[row.daily_challenge_id] = {
      challengeId: row.daily_challenge_id,
      challengeDate,
      isCompleted: row.is_completed,
      progressPercent,
      completionTime: row.completion_time,
    }
    return result
  }, {})

  return {
    currentStreak: statsResult.data?.daily_current_streak ?? 0,
    maxStreak: statsResult.data?.daily_max_streak ?? 0,
    completedThisMonth: Object.values(participations).filter(
      (participation) => participation.isCompleted
    ).length,
    participations,
  }
}
