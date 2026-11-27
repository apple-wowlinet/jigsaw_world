import { connection } from 'next/server'
import { LeaderboardView } from '@/components/leaderboard/LeaderboardView'
import { getServerLeaderboard } from '@/lib/data/server-leaderboard'
import { createPageMetadata } from '@/lib/seo'

export const metadata = createPageMetadata(
  'Monthly Jigsaw Puzzle Leaderboard',
  'Explore this month’s top jigsaw puzzle solvers on JigsawWorld. Compare monthly piece totals, completed puzzles, and solving times to see who leads.',
  '/leaderboard/monthly'
)

export default async function MonthlyLeaderboardPage() {
  await connection()
  const initialResult = await getServerLeaderboard('monthly')
  return <LeaderboardView period="monthly" initialResult={initialResult} />
}
