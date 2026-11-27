'use client'

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react'
import { PuzzleCard } from '@/components/ui/PuzzleCard'
import Link from 'next/link'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flower2,
  Mountain,
  Puzzle,
  Sun,
  TreePine,
  Waves,
} from 'lucide-react'
import {
  usePathname,
  useRouter,
  useSearchParams,
} from 'next/navigation'
import {
  type CategoryPuzzlePage,
  type DisplayDifficulty,
  type PublicCategory,
  type PublicPuzzle,
} from '@/lib/data/public'
import { mergeCategoryCatalogue } from '@/lib/data/category-catalogue'
import {
  buildCategoryTaxonomy,
  getCategoryAncestors,
  getCategoryChildren,
} from '@/lib/data/category-taxonomy'
import { cn } from '@/lib/utils'

const ITEMS_PER_PAGE = 24
const VISIBLE_CATEGORY_TABS = 7

type PieceFilter = 'any' | 'small' | 'medium' | 'large'
type SortOrder = 'popular' | 'rating' | 'newest' | 'pieces'

const iconMap: Record<string, ComponentType<{ className?: string }>> = {
  trees: TreePine,
  mountain: Mountain,
  'flower-2': Flower2,
  waves: Waves,
  sun: Sun,
}

function combineCategories(remoteCategories: PublicCategory[]) {
  const catalogue = mergeCategoryCatalogue(remoteCategories)
  const knownSlugs = new Set(catalogue.map((category) => category.slug))
  return [
    ...catalogue,
    ...remoteCategories.filter((category) => !knownSlugs.has(category.slug)),
  ]
}

function getPaginationItems(totalPages: number, currentPage: number) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1)
  }

  const pages = new Set([
    1,
    totalPages,
    currentPage - 1,
    currentPage,
    currentPage + 1,
  ])
  const visiblePages = [...pages]
    .filter((page) => page > 0 && page <= totalPages)
    .sort((a, b) => a - b)
  const items: Array<number | 'ellipsis-start' | 'ellipsis-end'> = []

  visiblePages.forEach((page, index) => {
    const previous = visiblePages[index - 1]
    if (previous && page - previous > 1) {
      items.push(index === 1 ? 'ellipsis-start' : 'ellipsis-end')
    }
    items.push(page)
  })

  return items
}


const VALID_DIFFICULTIES: Array<'All' | DisplayDifficulty> = ['All', 'Easy', 'Medium', 'Hard', 'Expert']
const VALID_PIECES: PieceFilter[] = ['any', 'small', 'medium', 'large']
const VALID_SORTS: SortOrder[] = ['popular', 'rating', 'newest', 'pieces']

function parseDifficultyParam(value: string | null): 'All' | DisplayDifficulty {
  return value && VALID_DIFFICULTIES.includes(value as 'All' | DisplayDifficulty)
    ? (value as 'All' | DisplayDifficulty)
    : 'All'
}

function parsePieceParam(value: string | null): PieceFilter {
  return value && VALID_PIECES.includes(value as PieceFilter) ? (value as PieceFilter) : 'any'
}

function parseSortParam(value: string | null): SortOrder {
  return value && VALID_SORTS.includes(value as SortOrder) ? (value as SortOrder) : 'popular'
}

export function CategoryContent({ slug, initialCategories, initialPage, initialPageNumber }: {
  slug: string
  initialCategories: PublicCategory[]
  initialPage: CategoryPuzzlePage
  initialPageNumber: number
}) {
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [categories] = useState<PublicCategory[]>(() =>
    combineCategories(initialCategories)
  )
  const [filteredPuzzles, setPuzzles] = useState<PublicPuzzle[]>(initialPage.puzzles)
  const [filteredCategoryTotal, setCategoryTotal] = useState(initialPage.categoryTotal)
  const [filteredCount, setFilteredTotal] = useState(initialPage.filteredTotal)
  const [puzzlesLoading, setPuzzlesLoading] = useState(false)
  const [difficulty, setDifficulty] = useState<'All' | DisplayDifficulty>(() =>
    parseDifficultyParam(searchParams.get('difficulty'))
  )
  const [pieceFilter, setPieceFilter] = useState<PieceFilter>(() =>
    parsePieceParam(searchParams.get('pieces'))
  )
  const [sortOrder, setSortOrder] = useState<SortOrder>(() =>
    parseSortParam(searchParams.get('sort'))
  )
  const [moreCategoriesOpen, setMoreCategoriesOpen] = useState(false)
  const moreMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!moreCategoriesOpen) return
    const handlePointer = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setMoreCategoriesOpen(false)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreCategoriesOpen(false)
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [moreCategoriesOpen])

  const taxonomy = useMemo(
    () => buildCategoryTaxonomy(categories),
    [categories]
  )
  const category = taxonomy.find((node) => node.slug === slug)
  const ancestors = category ? getCategoryAncestors(category, taxonomy) : []
  const children = category ? getCategoryChildren(category.slug, taxonomy) : []

  const defaultFilters = difficulty === 'All' && pieceFilter === 'any' && sortOrder === 'popular'
  const puzzles = defaultFilters ? initialPage.puzzles : filteredPuzzles
  const categoryTotal = defaultFilters ? initialPage.categoryTotal : filteredCategoryTotal
  const filteredTotal = defaultFilters ? initialPage.filteredTotal : filteredCount
  const requestedPage = Number.parseInt(searchParams.get('page') ?? '1', 10)
  const totalPages = Math.max(1, Math.ceil(filteredTotal / ITEMS_PER_PAGE))
  // Default pagination is supplied by the server on navigation. Do not also
  // fetch the pending URL page in the browser using the previous page's totals.
  const currentPage = defaultFilters ? initialPageNumber : Number.isFinite(requestedPage)
    ? Math.min(Math.max(requestedPage, 1), totalPages)
    : 1

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    async function loadPuzzles() {
      if (difficulty === 'All' && pieceFilter === 'any' && sortOrder === 'popular'
        && currentPage === initialPageNumber) {
        setPuzzlesLoading(false)
        return
      }
      setPuzzlesLoading(true)

      try {
        const query = new URLSearchParams({
          page: currentPage.toString(), difficulty, pieces: pieceFilter, sort: sortOrder,
        })
        const response = await fetch(`/api/catalogue/category/${encodeURIComponent(slug)}?${query}`, {
          signal: controller.signal,
        })
        if (!response.ok) throw new Error('Failed to load category puzzles')
        const page: CategoryPuzzlePage = await response.json()

        if (cancelled) return
        setPuzzles(page.puzzles)
        setCategoryTotal(page.categoryTotal)
        setFilteredTotal(page.filteredTotal)
      } catch (error) {
        if (cancelled) return
        console.error(error)
        setPuzzles([])
        setCategoryTotal(0)
        setFilteredTotal(0)
      } finally {
        if (!cancelled) {
          setPuzzlesLoading(false)
        }
      }
    }

    loadPuzzles()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [currentPage, difficulty, pieceFilter, slug, sortOrder, initialPage, initialPageNumber])

  const updateFilterUrl = (next: {
    difficulty?: 'All' | DisplayDifficulty
    pieces?: PieceFilter
    sort?: SortOrder
    page?: number
  }) => {
    const nextParams = new URLSearchParams(searchParams.toString())
    const nextDiff = next.difficulty ?? difficulty
    const nextPieces = next.pieces ?? pieceFilter
    const nextSort = next.sort ?? sortOrder
    const nextPage = next.page ?? 1

    if (nextDiff === 'All') nextParams.delete('difficulty')
    else nextParams.set('difficulty', nextDiff)

    if (nextPieces === 'any') nextParams.delete('pieces')
    else nextParams.set('pieces', nextPieces)

    if (nextSort === 'popular') nextParams.delete('sort')
    else nextParams.set('sort', nextSort)

    if (nextPage <= 1) nextParams.delete('page')
    else nextParams.set('page', nextPage.toString())

    const query = nextParams.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  const goToPage = (page: number) => {
    const nextPage = Math.min(Math.max(page, 1), totalPages)
    updateFilterUrl({ page: nextPage })
    document.getElementById('puzzle-grid')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })
  }

  if (!category) {
    return (
      <div className="flex min-h-[65vh] items-center justify-center bg-background px-4">
        <div className="text-center">
          <Puzzle className="mx-auto mb-4 h-12 w-12 text-sand-dark" />
          <h1 className="font-display text-2xl font-semibold">Category not found</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            The category you&apos;re looking for doesn&apos;t exist.
          </p>
          <Link
            href="/categories"
            className="btn btn-primary btn-md mt-6"
          >
            Browse categories
          </Link>
        </div>
      </div>
    )
  }

  const CategoryIcon = iconMap[category.icon] ?? Puzzle
  const primaryChildren = children.slice(0, VISIBLE_CATEGORY_TABS)
  const overflowChildren = children.slice(VISIBLE_CATEGORY_TABS)
  const paginationItems = getPaginationItems(totalPages, currentPage)
  const visibleStart = filteredTotal > 0
    ? (currentPage - 1) * ITEMS_PER_PAGE + 1
    : 0
  const visibleEnd = Math.min(currentPage * ITEMS_PER_PAGE, filteredTotal)
  const resultSummary = filteredTotal > 0
    ? `Showing ${visibleStart}–${visibleEnd} of ${filteredTotal}${filteredTotal !== categoryTotal ? ` matching puzzles (${categoryTotal} total)` : ' puzzles'}`
    : `0 matching puzzles (${categoryTotal} total)`

  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto max-w-[1380px] px-4 pb-16 pt-5 sm:px-6 lg:px-8">
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap text-[11px] font-medium text-slate-500 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:text-xs"
        >
          <Link href="/" className="transition hover:text-accent">
            Home
          </Link>
          <ChevronRight className="h-3 w-3 shrink-0 text-sand-dark" />
          <Link href="/categories" className="transition hover:text-accent">
            Categories
          </Link>
          {ancestors.map((ancestor) => (
            <span key={ancestor.slug} className="contents">
              <ChevronRight className="h-3 w-3 shrink-0 text-sand-dark" />
              <Link
                href={`/category/${ancestor.slug}`}
                className="transition hover:text-accent"
              >
                {ancestor.name}
              </Link>
            </span>
          ))}
          <ChevronRight className="h-3 w-3 shrink-0 text-sand-dark" />
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            {category.name}
          </span>
        </nav>

        <header className="mt-4 flex items-center gap-5">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-border bg-primary-subtle shadow-sm sm:h-[72px] sm:w-[72px]">
            <CategoryIcon className="h-8 w-8 text-primary sm:h-9 sm:w-9" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display truncate text-[30px] font-semibold leading-tight tracking-[-0.01em] text-foreground sm:text-[36px]">
              {category.name} Puzzles
            </h1>
            <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground sm:text-sm">
              {category.description}
            </p>
            <p className="mt-1.5 inline-flex items-center gap-2 text-xs font-bold text-muted-foreground">
              <Puzzle className="h-4 w-4 fill-accent text-accent" />
              {categoryTotal.toLocaleString()} puzzles
            </p>
          </div>
        </header>

        <section
          aria-label="Category and puzzle filters"
          className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex min-w-0 items-center gap-1">
            <div className="-mx-1 flex min-w-0 items-center gap-1 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Link
                href={`/category/${category.slug}`}
                className="inline-flex h-8 shrink-0 items-center rounded-md bg-primary px-4 text-xs font-bold text-primary-foreground shadow-sm"
              >
                All
              </Link>
              {primaryChildren.map((child) => (
                <Link
                  key={child.slug}
                  href={`/category/${child.slug}`}
                  className="inline-flex h-8 shrink-0 items-center rounded-md border border-[#ddd2ba] bg-card px-4 text-xs font-semibold text-muted-foreground transition hover:border-accent/60 hover:text-accent dark:border-[#3b3327]"
                >
                  {child.name}
                </Link>
              ))}
            </div>
            {overflowChildren.length > 0 && (
              <div ref={moreMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={moreCategoriesOpen}
                  aria-haspopup="menu"
                  onClick={() => setMoreCategoriesOpen((open) => !open)}
                  className="flex h-8 items-center gap-1 rounded-md border border-[#ddd2ba] bg-card px-4 text-xs font-semibold text-muted-foreground transition hover:border-accent/60 dark:border-[#3b3327]"
                >
                  More
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 transition',
                      moreCategoriesOpen && 'rotate-180'
                    )}
                  />
                </button>
                {moreCategoriesOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-10 z-30 min-w-40 overflow-hidden rounded-lg border border-border bg-popover p-1.5 shadow-xl"
                  >
                    {overflowChildren.map((child) => (
                      <Link
                        key={child.slug}
                        href={`/category/${child.slug}`}
                        role="menuitem"
                        onClick={() => setMoreCategoriesOpen(false)}
                        className="block rounded-md px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-secondary hover:text-accent"
                      >
                        {child.name}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 sm:flex sm:justify-end">
            <FilterSelect
              label="Difficulty"
              value={difficulty}
              onChange={(value) => {
                const nextDifficulty = value as typeof difficulty
                setDifficulty(nextDifficulty)
                updateFilterUrl({ difficulty: nextDifficulty, page: 1 })
              }}
              options={[
                ['All', 'All'],
                ['Easy', 'Easy'],
                ['Medium', 'Medium'],
                ['Hard', 'Hard'],
                ['Expert', 'Expert'],
              ]}
            />
            <FilterSelect
              label="Sort"
              value={sortOrder}
              onChange={(value) => {
                const nextSort = value as SortOrder
                setSortOrder(nextSort)
                updateFilterUrl({ sort: nextSort, page: 1 })
              }}
              options={[
                ['popular', 'Popular'],
                ['rating', 'Rating'],
                ['newest', 'Newest'],
                ['pieces', 'Pieces'],
              ]}
            />
            <FilterSelect
              label="Pieces"
              value={pieceFilter}
              onChange={(value) => {
                const nextPieces = value as PieceFilter
                setPieceFilter(nextPieces)
                updateFilterUrl({ pieces: nextPieces, page: 1 })
              }}
              options={[
                ['any', 'Any'],
                ['small', 'Up to 100'],
                ['medium', '101–200'],
                ['large', '201+'],
              ]}
            />
          </div>
        </section>

        <div className="mt-3 text-right text-[11px] font-medium text-muted-foreground sm:text-xs">
          {resultSummary}
        </div>

        <section
          id="puzzle-grid"
          aria-busy={puzzlesLoading}
          className={cn(
            'scroll-mt-24 pt-4 transition-opacity',
            puzzlesLoading && 'opacity-60'
          )}
        >
          {puzzles.length > 0 ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {puzzles.map((puzzle, index) => (
                <PuzzleCard
                  key={puzzle.uuid}
                  puzzle={puzzle}
                  priority={index === 0}
                />
              ))}
            </div>
          ) : (
            <div className="flex min-h-56 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 px-6 text-center">
              <Puzzle className="mb-3 h-9 w-9 text-sand-dark" />
              <h2 className="font-display text-sm font-semibold">No puzzles found</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Try another difficulty or piece count.
              </p>
            </div>
          )}
        </section>

        {filteredTotal > 0 && (
          <nav
            aria-label="Puzzle pages"
            className="mt-4 flex items-center justify-center gap-1.5"
          >
            <PaginationButton
              label="Previous page"
              disabled={currentPage === 1}
              onClick={() => goToPage(currentPage - 1)}
            >
              <ChevronLeft className="h-4 w-4" />
            </PaginationButton>
            {paginationItems.map((item) =>
              typeof item === 'number' ? (
                <button
                  key={item}
                  type="button"
                  onClick={() => goToPage(item)}
                  aria-label={`Page ${item}`}
                  aria-current={item === currentPage ? 'page' : undefined}
                  className={cn(
                    'flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-md border px-2 text-xs font-bold transition',
                    item === currentPage
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-[#ddd2ba] bg-card text-muted-foreground hover:border-accent/60 hover:text-accent dark:border-[#3b3327]'
                  )}
                >
                  {item}
                </button>
              ) : (
                <span
                  key={item}
                  className="flex h-8 w-6 items-center justify-center text-xs text-slate-400"
                >
                  …
                </span>
              )
            )}
            <PaginationButton
              label="Next page"
              disabled={currentPage === totalPages}
              onClick={() => goToPage(currentPage + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </PaginationButton>
          </nav>
        )}
      </main>
    </div>
  )
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Array<[string, string]>
  onChange: (value: string) => void
}) {
  return (
    <label className="relative min-w-0 sm:min-w-[108px]">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 w-full appearance-none rounded-md border border-input bg-card py-0 pl-2.5 pr-7 text-[11px] font-semibold text-muted-foreground shadow-sm outline-none transition focus:border-accent sm:pl-3 sm:text-xs"
      >
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {label}: {optionLabel}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
    </label>
  )
}

function PaginationButton({
  children,
  label,
  disabled,
  onClick,
}: {
  children: React.ReactNode
  label: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-[#ddd2ba] bg-card text-muted-foreground transition hover:border-accent/60 hover:text-accent disabled:cursor-not-allowed disabled:opacity-35 dark:border-[#3b3327]"
    >
      {children}
    </button>
  )
}

