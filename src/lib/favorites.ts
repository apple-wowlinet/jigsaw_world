import { supabase } from '@/lib/supabase'
import { mapPuzzle, type PublicPuzzle } from '@/lib/data/public'

export async function fetchFavoriteStatus(userId: string, puzzleId: string) {
  const { data, error } = await supabase
    .from('favorites')
    .select('puzzle_id')
    .eq('user_id', userId)
    .eq('puzzle_id', puzzleId)
    .maybeSingle()

  if (error) throw error
  return data !== null
}

export async function fetchUserFavorites(userId: string): Promise<PublicPuzzle[]> {
  const { data, error } = await supabase
    .from('favorites')
    .select(`
      created_at,
      puzzles (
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
      )
    `)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) throw error

  const items: PublicPuzzle[] = []
  for (const row of data ?? []) {
    const puzzleRow = Array.isArray(row.puzzles) ? row.puzzles[0] : row.puzzles
    if (!puzzleRow) continue
    items.push(mapPuzzle(puzzleRow as unknown as Parameters<typeof mapPuzzle>[0]))
  }
  return items
}

export async function addFavorite(userId: string, puzzleId: string) {
  const { error } = await supabase
    .from('favorites')
    .insert({ user_id: userId, puzzle_id: puzzleId })

  // A repeated click/request is already in the desired state.
  if (error && error.code !== '23505') throw error
}

export async function removeFavorite(userId: string, puzzleId: string) {
  const { error } = await supabase
    .from('favorites')
    .delete()
    .eq('user_id', userId)
    .eq('puzzle_id', puzzleId)

  if (error) throw error
}
