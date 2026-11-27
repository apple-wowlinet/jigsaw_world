import { connection } from 'next/server'
import { LeaderboardView } from '@/components/leaderboard/LeaderboardView'
import { getServerLeaderboard } from '@/lib/data/server-leaderboard'

export default async function LeaderboardPage() {
  await connection()
  const initialResult = await getServerLeaderboard('all')
  return <LeaderboardView period="all" initialResult={initialResult} />
}
