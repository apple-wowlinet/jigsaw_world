import { connection } from 'next/server'
import { DailyChallengeClient } from '@/components/daily/DailyChallengeClient'
import { getDailyHistory, getDailyPuzzle } from '@/lib/data/server'

export default async function DailyPage() {
  await connection()
  const today = new Date().toISOString().slice(0, 10)
  const [dailyPuzzle, history] = await Promise.all([
    getDailyPuzzle(today),
    getDailyHistory(4, today),
  ])

  const historyPuzzles = history
    .filter((item) => item.challenge_id !== dailyPuzzle?.challenge_id)
    .slice(0, 3)

  return (
    <DailyChallengeClient
      dailyPuzzle={dailyPuzzle}
      historyPuzzles={historyPuzzles}
    />
  )
}
