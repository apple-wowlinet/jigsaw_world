import { supabase } from '@/lib/supabase'

export interface StartGameSessionInput {
  puzzleId: string
  pieceCount: number
  rotationEnabled: boolean
  dailyChallengeId?: string | null
}

export interface ResumeGameSessionInput {
  sessionId: string
  puzzleId: string
  pieceCount: number
  rotationEnabled: boolean
  dailyChallengeId?: string | null
  expectedElapsedSeconds?: number | null
  maxUnpausedDriftSeconds?: number
}

export interface ResumedGameSession {
  sessionId: string
  elapsedSeconds: number
}

export interface CompletedGameResult {
  session_id: string
  completion_time: number
  moves: number
  stars: number
  ranked: boolean
  daily_completed: boolean
}

export async function startGameSession({
  puzzleId,
  pieceCount,
  rotationEnabled,
  dailyChallengeId = null,
}: StartGameSessionInput): Promise<string> {
  const { data, error } = await supabase.rpc('start_game_session', {
    p_puzzle_id: puzzleId,
    p_piece_count: pieceCount,
    p_rotation_enabled: rotationEnabled,
    p_daily_challenge_id: dailyChallengeId,
  })

  if (error) throw error
  if (typeof data !== 'string' || !data) {
    throw new Error('The server did not create a game session.')
  }

  return data
}

export async function resumeGameSession({
  sessionId,
  puzzleId,
  pieceCount,
  rotationEnabled,
  dailyChallengeId = null,
  expectedElapsedSeconds = null,
  maxUnpausedDriftSeconds = 30,
}: ResumeGameSessionInput): Promise<ResumedGameSession | null> {
  const { data, error } = await supabase.rpc('resume_game_session', {
    p_session_id: sessionId,
    p_puzzle_id: puzzleId,
    p_piece_count: pieceCount,
    p_rotation_enabled: rotationEnabled,
    p_daily_challenge_id: dailyChallengeId,
    p_max_unpaused_drift_seconds: Math.max(0, Math.round(maxUnpausedDriftSeconds)),
    p_expected_elapsed_seconds:
      expectedElapsedSeconds === null || expectedElapsedSeconds === undefined
        ? null
        : Math.max(0, Math.round(expectedElapsedSeconds)),
  })

  if (error) throw error
  if (data === null || data === undefined) return null

  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The server returned an invalid resumed session.')
  }

  const row = data as { session_id?: unknown; elapsed_seconds?: unknown }
  if (
    typeof row.session_id !== 'string' ||
    !row.session_id ||
    typeof row.elapsed_seconds !== 'number' ||
    !Number.isFinite(row.elapsed_seconds)
  ) {
    throw new Error('The server returned an invalid resumed session.')
  }

  return {
    sessionId: row.session_id,
    elapsedSeconds: Math.max(0, Math.round(row.elapsed_seconds)),
  }
}

export async function checkpointGameSession(
  sessionId: string,
  progressPercent: number
): Promise<void> {
  const progress = Math.min(99, Math.max(0, Math.round(progressPercent)))
  const { error } = await supabase.rpc('checkpoint_game_session', {
    p_session_id: sessionId,
    p_progress_percent: progress,
  })

  if (error) throw error
}

export async function completeGameSession(
  sessionId: string,
  moves: number
): Promise<CompletedGameResult> {
  const { data, error } = await supabase.rpc('complete_game_session', {
    p_session_id: sessionId,
    p_moves: Math.max(0, Math.round(moves)),
  })

  if (error) throw error
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The server returned an invalid completion result.')
  }

  const result = data as unknown as CompletedGameResult
  if (
    typeof result.session_id !== 'string' ||
    typeof result.completion_time !== 'number' ||
    typeof result.moves !== 'number' ||
    typeof result.stars !== 'number' ||
    typeof result.ranked !== 'boolean' ||
    typeof result.daily_completed !== 'boolean'
  ) {
    throw new Error('The server returned an invalid completion result.')
  }

  return result
}

export async function setGameSessionPaused(sessionId: string, paused: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_game_session_paused', {
    p_session_id: sessionId,
    p_paused: paused,
  })
  if (error) throw error
}

export async function abandonGameSession(sessionId: string): Promise<void> {
  const { error } = await supabase.rpc('abandon_game_session', {
    p_session_id: sessionId,
  })

  if (error) throw error
}
