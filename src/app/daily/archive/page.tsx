import { connection } from 'next/server'
import { DailyArchiveClient } from '@/components/daily/DailyArchiveClient'
import { getDailyHistory } from '@/lib/data/server'

export default async function ArchivePage() {
  await connection()
  const today = new Date().toISOString().slice(0, 10)
  const archive = await getDailyHistory(60, today)

  return <DailyArchiveClient initialArchive={archive} />
}
