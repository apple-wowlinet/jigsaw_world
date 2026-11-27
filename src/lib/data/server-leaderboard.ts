import 'server-only'

import { createClient } from '@supabase/supabase-js'
import { fetchLeaderboard } from '@/lib/leaderboard'
import { fetchCatalogue } from './read-with-retry'
import type { LeaderboardPeriod, LeaderboardResult } from '@/lib/types'

const client = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchCatalogue },
  },
)

export async function getServerLeaderboard(
  period: LeaderboardPeriod
): Promise<LeaderboardResult | null> {
  try {
    return await fetchLeaderboard(period, client)
  } catch (error) {
    console.error('Failed to preload leaderboard:', error)
    return null
  }
}
