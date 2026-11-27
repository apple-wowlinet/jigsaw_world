import { connection } from 'next/server'
import { LeaderboardView } from '@/components/leaderboard/LeaderboardView'
import { getServerLeaderboard } from '@/lib/data/server-leaderboard'
import { createPageMetadata } from '@/lib/seo'

export const metadata = createPageMetadata(
  'Daily Jigsaw Puzzle Leaderboard',
  'See today’s top jigsaw puzzle solvers on JigsawWorld. Compare pieces completed, puzzles finished, and total solving time in the daily player rankings.',
  '/leaderboard/daily'
)

export default async function DailyLeaderboardPage() {
  await connection()
  const initialResult = await getServerLeaderboard('daily')
  return <LeaderboardView period="daily" initialResult={initialResult} />
}
