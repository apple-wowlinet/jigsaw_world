import { PuzzleDetailClient } from '@/components/puzzle/PuzzleDetailClient'
import { getPuzzleBySlug, getRelatedPuzzles } from '@/lib/data/server'

export default async function PuzzleDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const puzzle = await getPuzzleBySlug(slug)
  const related = puzzle
    ? (await getRelatedPuzzles(puzzle.category_slug))
        .filter((candidate) => candidate.slug !== puzzle.slug)
        .slice(0, 4)
    : []

  return (
    <PuzzleDetailClient
      initialPuzzle={puzzle}
      initialRelatedPuzzles={related}
    />
  )
}
