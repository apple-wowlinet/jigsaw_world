import { connection } from 'next/server'
import { LeaderboardView } from '@/components/leaderboard/LeaderboardView'
import { getServerLeaderboard } from '@/lib/data/server-leaderboard'
import { createPageMetadata } from '@/lib/seo'

export const metadata = createPageMetadata(
  'Weekly Jigsaw Puzzle Leaderboard',
  'Follow this week’s leading jigsaw puzzle players on JigsawWorld. View weekly rankings by pieces completed, with puzzle totals and solving times.',
  '/leaderboard/weekly'
)

export default async function WeeklyLeaderboardPage() {
  await connection()
  const initialResult = await getServerLeaderboard('weekly')
  return <LeaderboardView period="weekly" initialResult={initialResult} />
}
