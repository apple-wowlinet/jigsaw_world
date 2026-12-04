'use client'

import { useParams, useRouter, useSearchParams } from 'next/navigation'
import Image from 'next/image'
import { useState, useEffect, useRef, Suspense, useCallback, useMemo } from 'react'
import {
  Play, Pause, RotateCcw, Clock, Shuffle, Eye, EyeOff,
  ChevronLeft, ChevronRight, Star, X, Volume2, VolumeX, RefreshCw, Info,
  Frame, Image as ImageIcon, Maximize2, Palette, ZoomIn, ZoomOut,
  Sparkles, PanelBottom, Maximize, Minimize, RotateCw, SlidersHorizontal,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tooltip } from '@/components/ui/tooltip'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { Utils } from '@/lib/puzzle/core/utils'
import { getCanvasImageUrl } from '@/lib/images/urls'
import {
  Subject,
  computeChoices,
  computeExactChoice,
  optimizeSubjectSize,
  type SubjectData,
} from '@/lib/puzzle/core/subject'
import type { PieceChoice, SaveGameV6 } from '@/lib/puzzle/core/types'
import { PuzzleCanvas, type PuzzleCanvasHandle } from '@/components/puzzle/PuzzleCanvas'
import { PieceTray } from '@/components/puzzle/PieceTray'
import { ResumeDialog } from '@/components/puzzle/ResumeDialog'
import { clearPuzzleSaves, loadSave, storeSave, clearSave, getRotationPref, setRotationPref } from '@/lib/puzzle/storage/save-store'
import { getImage } from '@/lib/puzzle/storage/image-store'
import { sfx } from '@/lib/puzzle/audio/sfx'
import { fetchPuzzleBySlug, fetchPuzzles } from '@/lib/data/public'
import { useAuth } from '@/components/auth/AuthProvider'
import {
  abandonGameSession,
  checkpointGameSession,
  completeGameSession,
  resumeGameSession,
  startGameSession,
  setGameSessionPaused,
  type CompletedGameResult,
} from '@/lib/game-sessions'
import {
  getPuzzlePieceCounts,
  resolvePuzzlePieceCount,
} from '@/lib/puzzle/piece-counts'

interface PuzzleMeta {
  id: string
  slug: string
  title: string
  image_url: string
  difficulty: 'easy' | 'medium' | 'hard' | 'expert'
  piece_count: number
}

type PuzzleImageSource =
  | { type: 'stored'; key: string }
  | { type: 'remote'; url: string }

type RecordingState =
  | 'waiting'
  | 'connecting'
  | 'recording'
  | 'saving'
  | 'verified'
  | 'local'
  | 'failed'

const BOARD_MAT_OPTIONS: Array<{
  id: 'default' | 'felt' | 'baize' | 'linen'
  label: string
  swatch: string
}> = [
  { id: 'default', label: 'Default', swatch: 'bg-card border-border' },
  { id: 'felt', label: 'Felt', swatch: 'bg-[#363940] border-white/20' },
  { id: 'baize', label: 'Baize', swatch: 'bg-[#1d352a] border-white/20' },
  { id: 'linen', label: 'Linen', swatch: 'bg-[#efe8da] border-[#c8bc9e]' },
]

function parseRequestedPieceCount(value: string | null): number | null {
  if (value === null) return null
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

function PlayPuzzleContent() {
  const { user, loading: authLoading } = useAuth()
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const slug = params?.slug as string
  const isCustom = slug === 'custom'
  const idbKey = isCustom ? searchParams?.get('img') ?? '' : ''
  const requestedPiecesParam = searchParams?.get('pieces')
  const requestedNop = parseRequestedPieceCount(requestedPiecesParam)
  const dailyChallengeId = isCustom ? null : searchParams?.get('daily') ?? null
  const isDaily = dailyChallengeId !== null
  // 存档 id：目录 slug 或 idb:<key>
  const puzzleId = isCustom
    ? `idb:${idbKey}`
    : isDaily
      ? `daily:${dailyChallengeId}:${slug}`
      : slug

  const [isPlaying, setIsPlaying] = useState(false)
  const [isReady, setIsReady] = useState(false)
  const [isCompleted, setIsCompleted] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [timer, setTimer] = useState(0)
  const [progress, setProgress] = useState(0)
  const [moves, setMoves] = useState(0)
  const [showPreview, setShowPreview] = useState(true)
  const [edgesOnly, setEdgesOnly] = useState(false)
  const [showMiniPreview, setShowMiniPreview] = useState(false)
  const [boardSurface, setBoardSurface] = useState<'default' | 'felt' | 'baize' | 'linen'>('default')
  const [focusMode, setFocusMode] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [trayOpen, setTrayOpen] = useState(false)
  const [trayVersion, setTrayVersion] = useState(0)
  const [showRestartConfirm, setShowRestartConfirm] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [customTitle, setCustomTitle] = useState<string | null>(null)
  const [nextPuzzle, setNextPuzzle] = useState<{
    slug: string
    title: string
    image_url: string
    piece_count: number
  } | null>(null)
  const [muted, setMuted] = useState(false)
  const [rotationOn, setRotationOn] = useState(false)
  const [choices, setChoices] = useState<PieceChoice[]>([])
  const [selectedNop, setSelectedNop] = useState(0)
  const [remotePuzzle, setRemotePuzzle] = useState<PuzzleMeta | null>(null)
  const [loadedRemoteSlug, setLoadedRemoteSlug] = useState<string | null>(null)
  const [recordingState, setRecordingState] = useState<RecordingState>('waiting')
  const [serverResult, setServerResult] = useState<CompletedGameResult | null>(null)

  // 游戏构建参数（作为 PuzzleCanvas 的 key 输入，变化即重建）
  const [subject, setSubject] = useState<SubjectData | null>(null)
  const [choice, setChoice] = useState<PieceChoice | null>(null)
  const [seed, setSeed] = useState(0)
  const [pendingSave, setPendingSave] = useState<SaveGameV6 | null>(null)
  const [resumeCandidate, setResumeCandidate] = useState<SaveGameV6 | null>(null)

  const pageWrapRef = useRef<HTMLDivElement>(null)
  const canvasWrapRef = useRef<HTMLDivElement>(null)
  const trayRef = useRef<HTMLDivElement>(null)
  const optionsMenuRef = useRef<HTMLDivElement>(null)
  const gameRef = useRef<PuzzleCanvasHandle>(null)
  const imgRef = useRef<HTMLImageElement | ImageBitmap | null>(null)
  const baseSizeRef = useRef({ w: 0, h: 0 }) // 自动尺寸（档位计算基准）
  const boardRef = useRef({ w: 0, h: 0 })
  const timerStartRef = useRef(0)
  const timerLockedRef = useRef(0)
  const timerRunningRef = useRef(false)
  const isCompletedRef = useRef(false)
  const hasProgressRef = useRef(false)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const serverSessionRef = useRef<string | null>(null)
  const pendingSessionIdRef = useRef<string | null>(null)
  const serverStartRef = useRef<Promise<string | null> | null>(null)
  const serverAttemptRef = useRef(0)
  const serverClockQueueRef = useRef<Promise<void>>(Promise.resolve())
  const lastCheckpointRef = useRef({ sessionId: '', progress: 0, at: 0 })
  const flushSaveRef = useRef<() => void>(() => {})
  const syncServerClockRef = useRef<(paused: boolean) => void>(() => {})

  useEffect(() => {
    isCompletedRef.current = isCompleted
  }, [isCompleted])

  useEffect(() => {
    if (isCustom) return

    let cancelled = false

    fetchPuzzleBySlug(slug).then((item) => {
      if (cancelled) return
      setRemotePuzzle(item ? {
        id: item.uuid,
        slug: item.slug,
        title: item.title,
        image_url: item.image_url,
        difficulty: item.difficulty.toLowerCase() as PuzzleMeta['difficulty'],
        piece_count: item.piece_count,
      } : null)
      setLoadedRemoteSlug(slug)
    })

    return () => { cancelled = true }
  }, [isCustom, slug])

  const puzzle = useMemo<PuzzleMeta | null>(() => {
    if (isCustom) {
      return idbKey
        ? {
            id: 'custom',
            slug: 'custom',
            title: customTitle || 'My Puzzle',
            image_url: '',
            difficulty: 'medium',
            piece_count: 100,
          }
        : null
    }
    return remotePuzzle
  }, [isCustom, idbKey, customTitle, remotePuzzle])

  // 上传拼图与目录拼图只在图片来源上有区别；后续构建及玩法完全共用。
  const imageSource = useMemo<PuzzleImageSource | null>(() => {
    if (!puzzle) return null
    return isCustom
      ? { type: 'stored', key: idbKey }
      : { type: 'remote', url: puzzle.image_url }
  }, [puzzle, isCustom, idbKey])

  const pieceCount = choice?.nop ?? 0
  const puzzleLoading = !isCustom && loadedRemoteSlug !== slug
  const completedImageUrl = useMemo(() => {
    if (!isCompleted) return ''
    if (!isCustom || !subject) return puzzle?.image_url ?? ''

    try {
      return subject.canvas.toDataURL('image/jpeg', 0.9)
    } catch {
      return puzzle?.image_url ?? ''
    }
  }, [isCompleted, isCustom, puzzle?.image_url, subject])
  const currentGameQuery = searchParams?.toString()
  const loginHref = `/login?next=${encodeURIComponent(
    `/play/${slug}${currentGameQuery ? `?${currentGameQuery}` : ''}`
  )}`

  /* ---------------- 计时 ---------------- */

  const currentElapsed = useCallback(() => {
    const running = timerRunningRef.current
      ? performance.now() - timerStartRef.current
      : 0
    return Math.round((timerLockedRef.current + running) / 1000)
  }, [])

  useEffect(() => {
    if (!isPlaying) return
    const id = setInterval(() => setTimer(currentElapsed()), 500)
    return () => clearInterval(id)
  }, [isPlaying, currentElapsed])

  const startClock = useCallback((baseSeconds = 0) => {
    timerLockedRef.current = baseSeconds * 1000
    timerStartRef.current = performance.now()
    timerRunningRef.current = true
    setTimer(baseSeconds)
    setIsPlaying(true)
  }, [])

  const pauseClock = useCallback(() => {
    if (timerRunningRef.current) {
      timerLockedRef.current += performance.now() - timerStartRef.current
      timerRunningRef.current = false
    }
    setTimer(currentElapsed())
    setIsPlaying(false)
  }, [currentElapsed])

  // Capture the current session (including a pending start) and serialize clock
  // changes so a slow pause request cannot arrive after its matching resume.
  const syncServerClock = useCallback((paused: boolean) => {
    const session = serverSessionRef.current ?? serverStartRef.current
    if (!session) return
    const attempt = serverAttemptRef.current
    const request = serverClockQueueRef.current.then(async () => {
      const sessionId = await session
      if (!sessionId || attempt !== serverAttemptRef.current) return
      await setGameSessionPaused(sessionId, paused)
    })
    serverClockQueueRef.current = request
    void request.catch((error) => {
      if (attempt !== serverAttemptRef.current) return
      console.error('Failed to synchronize game clock:', error)
      setRecordingState('failed')
    })
  }, [])

  const abandonActiveSession = useCallback(() => {
    serverAttemptRef.current += 1
    const sessionId = serverSessionRef.current
    serverSessionRef.current = null
    pendingSessionIdRef.current = null
    serverStartRef.current = null
    serverClockQueueRef.current = Promise.resolve()
    lastCheckpointRef.current = { sessionId: '', progress: 0, at: 0 }
    setServerResult(null)

    if (sessionId) {
      void abandonGameSession(sessionId).catch((error) => {
        console.error('Failed to abandon game session:', error)
      })
    }
  }, [])

  const detachAndPauseSession = useCallback(() => {
    serverAttemptRef.current += 1
    const sessionId = serverSessionRef.current
    serverSessionRef.current = null
    pendingSessionIdRef.current = null
    serverStartRef.current = null
    serverClockQueueRef.current = Promise.resolve()
    lastCheckpointRef.current = { sessionId: '', progress: 0, at: 0 }
    setServerResult(null)

    if (sessionId) {
      void setGameSessionPaused(sessionId, true).catch(() => undefined)
    }
  }, [])

  /* ---------------- 自动存档 ---------------- */

  const flushSave = useCallback(() => {
    const game = gameRef.current
    if (!game || !choice) return
    if (game.isComplete()) {
      clearPuzzleSaves(puzzleId)
      return
    }
    const save = game.getSave(currentElapsed())
    if (!save) return

    const sessionId = serverSessionRef.current
    const persistedSessionId = sessionId ?? pendingSessionIdRef.current
    storeSave(puzzleId, persistedSessionId ? { ...save, sessionId: persistedSessionId } : save)

    const checkpointProgress = game.getPercent()
    const now = Date.now()
    const checkpoint = lastCheckpointRef.current
    if (
      sessionId &&
      checkpointProgress > checkpoint.progress &&
      (checkpoint.sessionId !== sessionId || now - checkpoint.at >= 15_000)
    ) {
      lastCheckpointRef.current = {
        sessionId,
        progress: Math.min(99, checkpointProgress),
        at: now,
      }
      void checkpointGameSession(sessionId, checkpointProgress).catch((error) => {
        console.error('Failed to checkpoint game session:', error)
      })
    }
  }, [choice, puzzleId, currentElapsed])

  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(flushSave, 500)
  }, [flushSave])

  /* ---------------- 图片加载 + 构建 ---------------- */

  const loadSource = useCallback(async (): Promise<{
    img: HTMLImageElement | ImageBitmap
    name?: string
  }> => {
    if (!imageSource) throw new Error('missing-image')
    if (imageSource.type === 'stored') {
      const rec = await getImage(imageSource.key)
      if (!rec) throw new Error('missing-image')
      const bitmap = await createImageBitmap(rec.blob, { imageOrientation: 'from-image' })
      return {
        img: bitmap,
        name: rec.name ? rec.name.replace(/\.[^/.]+$/, '') : undefined,
      }
    }
    return { img: await Utils.loadImage(getCanvasImageUrl(imageSource.url)) }
  }, [imageSource])

  /** 针对档位生成最优 subject（块尺寸 × 初始缩放 最大化）并应用 */
  const applyChoice = useCallback((c: PieceChoice) => {
    const img = imgRef.current
    if (!img) return
    const base = baseSizeRef.current
    const board = boardRef.current
    const opt = optimizeSubjectSize(base.w, base.h, c, board.w, board.h)
    const sub = Subject.createSized(img, opt.width, opt.height)
    setSubject(sub)
    setChoice({ ...c, size: opt.size })
    setSelectedNop(c.nop)
  }, [])

  // 初次加载：读图 → subject/choices → 检查存档
  useEffect(() => {
    if (!puzzle) return
    let cancelled = false
    ;(async () => {
      try {
        const { img, name } = await loadSource()
        if (cancelled) {
          if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
            img.close()
          }
          return
        }
        if (name) setCustomTitle(name)
        setIsReady(false)
        setLoadError(null)
        const wrap = canvasWrapRef.current
        const boardW = Math.max(320, wrap?.clientWidth ?? window.innerWidth)
        const boardH = Math.max(320, wrap?.clientHeight ?? window.innerHeight - 180)
        boardRef.current = { w: boardW, h: boardH }
        const previousImg = imgRef.current
        if (
          previousImg &&
          previousImg !== img &&
          typeof ImageBitmap !== 'undefined' &&
          previousImg instanceof ImageBitmap
        ) {
          previousImg.close()
        }
        imgRef.current = img
        // 自动尺寸只用于计算档位基准
        const autoSub = Subject.create(img, boardW, boardH)
        baseSizeRef.current = { w: autoSub.width, h: autoSub.height }
        const allowedCounts = getPuzzlePieceCounts(puzzle.piece_count)
        const cs = isCustom
          ? computeChoices(autoSub)
          : allowedCounts.map((nop) => {
              const exactChoice = computeExactChoice(autoSub, nop)
              if (!exactChoice) throw new Error(`invalid-piece-count:${nop}`)
              return exactChoice
            })
        if (cancelled) return
        setChoices(cs)
        setResumeCandidate(null)
        const rotPref = isDaily ? false : getRotationPref()
        setRotationOn(rotPref)
        setMuted(sfx.muted)

        const counts = cs.map((c) => c.nop)
        const defaultNop = isCustom
          ? counts[0]
          : resolvePuzzlePieceCount(null, counts, puzzle.piece_count)
        const currentPiecesParam = new URLSearchParams(
          window.location.search
        ).get('pieces')
        const initialNop = resolvePuzzlePieceCount(
          parseRequestedPieceCount(currentPiecesParam),
          counts,
          defaultNop
        )
        const initialChoice = cs.find((c) => c.nop === initialNop) ?? cs[0]
        const found: SaveGameV6 | null = loadSave(puzzleId, initialChoice.nop)
        if (found) {
          setSelectedNop(found.nop)
          setResumeCandidate(found)
        } else {
          setSeed((Math.random() * 1e9) | 0)
          setPendingSave(null)
          applyChoice(initialChoice)
        }
      } catch (err) {
        if (cancelled) return
        setLoadError(
          err instanceof Error && err.message === 'missing-image'
            ? "We couldn't find this image (it may have been cleared). Please upload it again."
            : 'Failed to load the image. Please try again later.'
        )
      }
    })()
    return () => {
      cancelled = true
      if (
        imgRef.current &&
        typeof ImageBitmap !== 'undefined' &&
        imgRef.current instanceof ImageBitmap
      ) {
        imgRef.current.close()
        imgRef.current = null
      }
    }
  }, [puzzle, puzzleId, loadSource, applyChoice, isCustom, isDaily, reloadNonce])

  /* ---------------- 续玩选择 ---------------- */

  const resumeFromSave = useCallback(() => {
    const save = resumeCandidate
    if (!save) return
    const c = choices.find((x) => x.nop === save.nop)
    if (!c) {
      setResumeCandidate(null)
      return
    }
    pendingSessionIdRef.current = save.sessionId ?? null
    setSeed(save.seed)
    setRotationOn(isDaily ? false : save.rot)
    setPendingSave(save)
    setResumeCandidate(null)
    applyChoice(c)
  }, [resumeCandidate, choices, applyChoice, isDaily])

  const restartFresh = useCallback(() => {
    if (resumeCandidate?.sessionId && user && !isCustom) {
      void abandonGameSession(resumeCandidate.sessionId).catch(() => undefined)
    }
    const savedNop = resumeCandidate?.nop
    if (savedNop) clearSave(puzzleId, savedNop)
    pendingSessionIdRef.current = null
    setPendingSave(null)
    setResumeCandidate(null)
    setRecordingState('waiting')
    setSeed((Math.random() * 1e9) | 0)
    const freshChoice = choices.find((c) => c.nop === savedNop) ?? choices[0]
    if (freshChoice) applyChoice(freshChoice)
  }, [resumeCandidate, user, isCustom, choices, puzzleId, applyChoice])

  /* ---------------- 游戏事件 ---------------- */

  const beginTrustedSession = useCallback(async () => {
    if (!puzzle || !choice || serverSessionRef.current || serverStartRef.current) return
    if (authLoading) return

    if (isCustom || !user) {
      setRecordingState('local')
      return
    }

    if (pendingSave) {
      if (!pendingSave.sessionId) {
        setRecordingState('local')
        return
      }

      const attempt = ++serverAttemptRef.current
      setRecordingState('connecting')

      const resumeRequest = resumeGameSession({
        sessionId: pendingSave.sessionId,
        puzzleId: puzzle.id,
        pieceCount: choice.nop,
        rotationEnabled: isDaily ? false : rotationOn,
        dailyChallengeId,
        expectedElapsedSeconds: pendingSave.elapsed,
      })
      const startRequest = resumeRequest.then(
        (resumed) => resumed?.sessionId ?? null,
        () => null
      )
      serverStartRef.current = startRequest
      if (!timerRunningRef.current) syncServerClock(true)

      try {
        const resumed = await resumeRequest
        if (attempt !== serverAttemptRef.current) {
          if (resumed) {
            void setGameSessionPaused(resumed.sessionId, true).catch(() => undefined)
          }
          return
        }
        if (!resumed) {
          pendingSessionIdRef.current = null
          setRecordingState('local')
          return
        }

        serverSessionRef.current = resumed.sessionId
        pendingSessionIdRef.current = resumed.sessionId
        lastCheckpointRef.current = {
          sessionId: resumed.sessionId,
          progress: gameRef.current?.getPercent() ?? 0,
          at: Date.now(),
        }
        timerLockedRef.current = resumed.elapsedSeconds * 1000
        if (timerRunningRef.current) {
          timerStartRef.current = performance.now()
        }
        setTimer(resumed.elapsedSeconds)
        setRecordingState('recording')
        flushSave()
      } catch (error) {
        if (attempt !== serverAttemptRef.current) return
        console.error('Failed to resume trusted game session:', error)
        setRecordingState('failed')
      } finally {
        if (serverStartRef.current === startRequest) serverStartRef.current = null
      }
      return
    }

    const attempt = ++serverAttemptRef.current
    setRecordingState('connecting')

    const startRequest = startGameSession({
      puzzleId: puzzle.id,
      pieceCount: choice.nop,
      rotationEnabled: isDaily ? false : rotationOn,
      dailyChallengeId,
    })
    serverStartRef.current = startRequest
    if (!timerRunningRef.current) syncServerClock(true)

    try {
      const sessionId = await startRequest
      if (attempt !== serverAttemptRef.current) {
        void abandonGameSession(sessionId).catch(() => undefined)
        return
      }

      serverSessionRef.current = sessionId
      pendingSessionIdRef.current = sessionId
      lastCheckpointRef.current = { sessionId, progress: 0, at: Date.now() }
      setRecordingState('recording')
      if (gameRef.current && (gameRef.current.getMoves() > 0 || gameRef.current.getPercent() > 0)) {
        flushSave()
      }
    } catch (error) {
      if (attempt !== serverAttemptRef.current) return
      console.error('Failed to start trusted game session:', error)
      setRecordingState('failed')
    } finally {
      if (serverStartRef.current === startRequest) serverStartRef.current = null
    }
  }, [
    authLoading,
    choice,
    dailyChallengeId,
    flushSave,
    isCustom,
    isDaily,
    pendingSave,
    puzzle,
    rotationOn,
    syncServerClock,
    user,
  ])

  const handleReady = useCallback(() => {
    setIsReady(true)
    setIsCompleted(false)
    setProgress(gameRef.current?.getPercent() ?? 0)
    setMoves(gameRef.current?.getMoves() ?? 0)
    startClock(pendingSave?.elapsed ?? 0)
    void beginTrustedSession()
  }, [startClock, pendingSave, beginTrustedSession])

  useEffect(() => {
    if (authLoading || !isReady || isCompleted || recordingState !== 'waiting') return
    const timerId = window.setTimeout(() => {
      void beginTrustedSession()
    }, 0)
    return () => window.clearTimeout(timerId)
  }, [authLoading, beginTrustedSession, isReady, isCompleted, recordingState])

  const submitCompletion = useCallback(async (completedMoves: number) => {
    const attempt = serverAttemptRef.current
    setRecordingState('saving')

    try {
      // A fast finish may happen before the start RPC returns. Keep that
      // session and wait for it rather than silently discarding the result.
      const sessionId = serverSessionRef.current ?? await serverStartRef.current
      if (attempt !== serverAttemptRef.current) return
      if (!sessionId) {
        setRecordingState('local')
        return
      }

      setRecordingState('saving')
      await serverClockQueueRef.current
      if (attempt !== serverAttemptRef.current) return
      const result = await completeGameSession(sessionId, completedMoves)
      if (attempt !== serverAttemptRef.current) return
      serverSessionRef.current = null
      setServerResult(result)
      setTimer(result.completion_time)
      setMoves(result.moves)
      setRecordingState(result.ranked ? 'recording' : 'verified')
    } catch (error) {
      if (attempt !== serverAttemptRef.current) return
      console.error('Failed to complete trusted game session:', error)
      setRecordingState('failed')
    }
  }, [])

  const handleComplete = useCallback(() => {
    const completedMoves = gameRef.current?.getMoves() ?? moves
    const localElapsed = currentElapsed()

    setIsCompleted(true)
    setProgress(100)
    setMoves(completedMoves)
    setTimer(localElapsed)
    pauseClock()
    syncServerClock(true)
    pendingSessionIdRef.current = null
    clearPuzzleSaves(puzzleId)

    if (serverSessionRef.current || serverStartRef.current) {
      void submitCompletion(completedMoves)
    }
  }, [currentElapsed, moves, pauseClock, puzzleId, submitCompletion, syncServerClock])

  /* ---------------- 控制操作 ---------------- */

  const rebuildWithChoice = useCallback(
    (c: PieceChoice) => {
      const hasProgress = Boolean(
        choice &&
        gameRef.current &&
        (gameRef.current.getMoves() > 0 || gameRef.current.getPercent() > 0)
      )
      if (hasProgress) {
        flushSave() // 换档前先落盘当前档并保留服务端会话
        detachAndPauseSession()
      } else {
        abandonActiveSession()
      }
      pauseClock()
      setRecordingState('waiting')
      setIsCompleted(false)
      setIsReady(false)
      setTimer(0)
      setProgress(0)
      setMoves(0)
      setResumeCandidate(null)
      // 该档若有存档则恢复，否则新开
      const existing = loadSave(puzzleId, c.nop)
      if (existing) {
        pendingSessionIdRef.current = existing.sessionId ?? null
        setSeed(existing.seed)
        setPendingSave(existing)
      } else {
        pendingSessionIdRef.current = null
        setSeed((Math.random() * 1e9) | 0)
        setPendingSave(null)
      }
      applyChoice(c)
    },
    [choice, flushSave, detachAndPauseSession, abandonActiveSession, pauseClock, puzzleId, applyChoice]
  )

  const navigateToPieceCount = useCallback((nop: number, replace = false) => {
    const nextParams = new URLSearchParams(window.location.search)
    nextParams.set('pieces', String(nop))
    const href = `/play/${slug}?${nextParams.toString()}`
    if (replace) {
      router.replace(href, { scroll: false })
    } else {
      router.push(href, { scroll: false })
    }
  }, [router, slug])

  // URL changes select a tier without reloading the source image. Invalid and
  // legacy values are canonicalized to the closest choice exposed by this page.
  useEffect(() => {
    if (!puzzle || choices.length === 0 || !imgRef.current) return

    const counts = choices.map((c) => c.nop)
    const defaultNop = isCustom
      ? counts[0]
      : resolvePuzzlePieceCount(null, counts, puzzle.piece_count)
    const resolvedNop = resolvePuzzlePieceCount(
      requestedNop,
      counts,
      defaultNop
    )

    if (
      requestedPiecesParam !== null &&
      requestedPiecesParam !== String(resolvedNop)
    ) {
      navigateToPieceCount(resolvedNop, true)
    }
  }, [
    choices,
    isCustom,
    navigateToPieceCount,
    puzzle,
    requestedNop,
    requestedPiecesParam,
  ])

  // Back/forward navigation applies the URL tier through an event callback,
  // keeping URL-driven state changes out of the source-image loading effect.
  useEffect(() => {
    if (!puzzle || choices.length === 0) return

    const handlePopState = () => {
      const currentParam = new URLSearchParams(window.location.search).get('pieces')
      const counts = choices.map((c) => c.nop)
      const defaultNop = isCustom
        ? counts[0]
        : resolvePuzzlePieceCount(null, counts, puzzle.piece_count)
      const resolvedNop = resolvePuzzlePieceCount(
        parseRequestedPieceCount(currentParam),
        counts,
        defaultNop
      )

      if (currentParam !== null && currentParam !== String(resolvedNop)) {
        navigateToPieceCount(resolvedNop, true)
      }
      if (selectedNop === resolvedNop) return

      const nextChoice = choices.find((c) => c.nop === resolvedNop)
      if (nextChoice) rebuildWithChoice(nextChoice)
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [
    choices,
    isCustom,
    navigateToPieceCount,
    puzzle,
    rebuildWithChoice,
    selectedNop,
  ])

  const resetGame = useCallback(() => {
    if (choice) clearSave(puzzleId, choice.nop)
    abandonActiveSession()
    pauseClock()
    setRecordingState('waiting')
    setShowRestartConfirm(false)
    setIsCompleted(false)
    setIsReady(false)
    setTimer(0)
    setProgress(0)
    setMoves(0)
    setPendingSave(null)
    setNextPuzzle(null)
    setSeed((Math.random() * 1e9) | 0)
  }, [choice, puzzleId, abandonActiveSession, pauseClock])

  const requestRestart = useCallback(() => {
    if (isReady && !isCompleted && (progress > 0 || moves > 0)) {
      setShowRestartConfirm(true)
      return
    }
    resetGame()
  }, [isCompleted, isReady, moves, progress, resetGame])

  const togglePause = useCallback(() => {
    syncServerClock(isPlaying)
    if (isPlaying) {
      pauseClock()
      gameRef.current?.setPaused(true)
      flushSave()
    } else {
      timerStartRef.current = performance.now()
      timerRunningRef.current = true
      setIsPlaying(true)
      gameRef.current?.setPaused(false)
    }
  }, [isPlaying, pauseClock, flushSave, syncServerClock])

  useEffect(() => {
    flushSaveRef.current = flushSave
    syncServerClockRef.current = syncServerClock
    hasProgressRef.current = moves > 0 || progress > 0
  }, [flushSave, syncServerClock, moves, progress])

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        flushSave()
        if (timerRunningRef.current && !isCompletedRef.current) {
          syncServerClock(true)
          pauseClock()
          gameRef.current?.setPaused(true)
        }
      }
    }
    const onPageHide = () => {
      flushSave()
      if (timerRunningRef.current && !isCompletedRef.current) {
        syncServerClock(true)
        pauseClock()
        gameRef.current?.setPaused(true)
      }
    }
    window.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    }
  }, [flushSave, pauseClock, syncServerClock])

  useEffect(() => {
    return () => {
      if (isCompletedRef.current) return
      if (hasProgressRef.current) {
        flushSaveRef.current()
        if (timerRunningRef.current) {
          syncServerClockRef.current(true)
        }
      } else if (serverSessionRef.current) {
        void abandonGameSession(serverSessionRef.current).catch(() => undefined)
      }
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const tag = (event.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (resumeCandidate || showRestartConfirm || isCompleted) return

      if (event.code === 'Space') {
        if (!isReady) return
        event.preventDefault()
        togglePause()
      } else if (event.key === 'p' || event.key === 'P') {
        setShowPreview((v) => !v)
      } else if (event.key === 'f' || event.key === 'F') {
        gameRef.current?.fitWorld()
      } else if (event.key === 'e' || event.key === 'E') {
        setEdgesOnly((v) => !v)
      } else if (event.key === 't' || event.key === 'T') {
        setTrayOpen((v) => !v)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isCompleted, isReady, resumeCandidate, showRestartConfirm, togglePause])

  useEffect(() => {
    try {
      const saved = localStorage.getItem('jw:board-surface')
      if (saved === 'default' || saved === 'felt' || saved === 'baize' || saved === 'linen') {
        setBoardSurface(saved)
      }
    } catch {
      /* ignore */
    }
  }, [])

  const selectBoardSurface = useCallback((next: 'default' | 'felt' | 'baize' | 'linen') => {
    setBoardSurface(next)
    try {
      localStorage.setItem('jw:board-surface', next)
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    if (!optionsOpen) return

    const handlePointerDown = (event: MouseEvent) => {
      if (optionsMenuRef.current && !optionsMenuRef.current.contains(event.target as Node)) {
        setOptionsOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOptionsOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [optionsOpen])

  const toggleFocusMode = useCallback(() => {
    const next = !focusMode
    if (next) {
      document.documentElement.dataset.playFocus = 'true'
      setFocusMode(true)
      if (!document.fullscreenElement) {
        void pageWrapRef.current?.requestFullscreen?.().catch(() => undefined)
      }
    } else {
      delete document.documentElement.dataset.playFocus
      setFocusMode(false)
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => undefined)
      }
    }
    requestAnimationFrame(() => gameRef.current?.resize({ forceFit: true }))
  }, [focusMode])

  useEffect(() => {
    let raf1 = 0
    let raf2 = 0
    const onFullscreenChange = () => {
      const isFullscreen = Boolean(document.fullscreenElement)
      if (isFullscreen) {
        document.documentElement.dataset.playFocus = 'true'
        setFocusMode(true)
      } else {
        delete document.documentElement.dataset.playFocus
        setFocusMode(false)
      }
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          gameRef.current?.resize({ forceFit: true })
        })
      })
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      delete document.documentElement.dataset.playFocus
    }
  }, [])

  useEffect(() => {
    if (!isReady) return
    gameRef.current?.setTrayMode(trayOpen)
    gameRef.current?.setDropToTrayHandler(
      trayOpen
        ? (_clientX, clientY) => {
            const rect = trayRef.current?.getBoundingClientRect()
            return Boolean(rect && clientY >= rect.top)
          }
        : null
    )
    setTrayVersion((v) => v + 1)
    const raf = requestAnimationFrame(() => gameRef.current?.resize())
    return () => cancelAnimationFrame(raf)
  }, [trayOpen, isReady])

  const trayItems = useMemo(() => {
    void trayVersion
    if (!trayOpen || !isReady) return []
    return gameRef.current?.getTrayItems() ?? []
  }, [trayOpen, isReady, trayVersion])

  useEffect(() => {
    if (!isCompleted || isCustom || !puzzle) return
    let cancelled = false

    fetchPuzzles({ limit: 8, orderBy: 'weekly' }).then((candidates) => {
      if (cancelled) return
      const next = candidates.find((item) => item.slug !== puzzle.slug)
      if (next) {
        setNextPuzzle({
          slug: next.slug,
          title: next.title,
          image_url: next.image_url,
          piece_count: next.piece_count,
        })
      }
    })

    return () => {
      cancelled = true
    }
  }, [isCompleted, isCustom, puzzle])

  const toggleMute = useCallback(() => {
    sfx.ensureContext()
    const next = !sfx.muted
    sfx.setMuted(next)
    setMuted(next)
  }, [])

  const toggleRotation = useCallback(() => {
    if (isDaily) return
    const next = !rotationOn
    // 中途切换旋转模式会重建拼图（存档依赖角度语义）
    if (isReady && progress > 0) {
      const ok = window.confirm('Switching rotation mode will restart this puzzle. Are you sure?')
      if (!ok) return
    }
    setRotationPref(next)
    abandonActiveSession()
    pauseClock()
    setRotationOn(next)
    setRecordingState('waiting')
    if (choice) clearSave(puzzleId, choice.nop)
    setPendingSave(null)
    setIsReady(false)
    setTimer(0)
    setProgress(0)
    setMoves(0)
    setSeed((Math.random() * 1e9) | 0)
  }, [
    abandonActiveSession,
    choice,
    isDaily,
    isReady,
    pauseClock,
    progress,
    puzzleId,
    rotationOn,
  ])

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }

  const calculateStars = () => {
    if (serverResult) return serverResult.stars
    if (!pieceCount) return 0
    const timePerPiece = timer / pieceCount
    const movesPerPiece = moves / pieceCount
    if (pieceCount <= 9) {
      if (timePerPiece < 20 && movesPerPiece < 3) return 3
      if (timePerPiece < 30 && movesPerPiece < 5) return 2
      return 1
    } else if (pieceCount <= 16) {
      if (timePerPiece < 15 && movesPerPiece < 4) return 3
      if (timePerPiece < 25 && movesPerPiece < 6) return 2
      return 1
    } else {
      if (timePerPiece < 12 && movesPerPiece < 5) return 3
      if (timePerPiece < 20 && movesPerPiece < 8) return 2
      return 1
    }
  }

  /* ---------------- 渲染 ---------------- */

  if (puzzleLoading || !puzzle || loadError) {
    return (
      <div className="min-h-[calc(100dvh-4rem)] bg-muted dark:bg-[#08080c] flex items-center justify-center">
        <div className="text-center max-w-sm px-6">
          {loadError ? (
            <>
              <p className="text-foreground font-medium mb-4">{loadError}</p>
              {isCustom ? (
                <Button onClick={() => router.push('/create')}>Create a puzzle</Button>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <Button
                    onClick={() => {
                      setLoadError(null)
                      setReloadNonce((n) => n + 1)
                    }}
                  >
                    Retry
                  </Button>
                  <Button variant="outline" onClick={() => router.push('/categories')}>
                    Browse puzzles
                  </Button>
                </div>
              )}
            </>
          ) : !puzzleLoading && !puzzle ? (
            <>
              <p className="text-foreground font-medium mb-4">
                This puzzle is not available or has not been published yet.
              </p>
              <Button onClick={() => router.push('/categories')}>Browse puzzles</Button>
            </>
          ) : (
            <>
              <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary border-t-transparent mx-auto mb-4" />
              <p className="text-muted-foreground">Loading puzzle...</p>
            </>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={pageWrapRef}
      className={cn(
        'bg-muted dark:bg-[#08080c] flex flex-col overflow-hidden',
        focusMode ? 'h-[100dvh]' : 'h-[calc(100dvh-4rem)]'
      )}
    >
      {/* Game Header */}
      <header className="relative z-[1000] bg-card dark:bg-[#13131a] border-b border-border dark:border-white/10 px-4 sm:px-6 py-2">
        <h1 className="sr-only">{puzzle.title}</h1>
        <div className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-3">
            <Link href="/">
              <Button variant="ghost" size="icon" className="hidden sm:flex dark:hover:bg-white/10" aria-label="Back to home">
                <ChevronLeft className="h-5 w-5" />
              </Button>
            </Link>
            <div className="flex items-center gap-3 text-sm text-muted-foreground">
              <select
                value={selectedNop}
                onChange={(e) => {
                  const nop = Number(e.target.value)
                  const c = choices.find((x) => x.nop === nop)
                  if (c) {
                    rebuildWithChoice(c)
                    navigateToPieceCount(c.nop)
                  }
                }}
                className="bg-secondary/60 dark:bg-[#0f172a] border border-border/60 dark:border-primary/35 rounded-lg pl-2.5 pr-1 py-1 shadow-sm dark:shadow-[0_0_0_1px_rgba(96,165,250,0.12)] text-sm font-semibold text-foreground dark:text-white dark:[&>option]:bg-[#0f172a] dark:[&>option]:text-white focus:outline-none focus:ring-2 focus:ring-primary/60 cursor-pointer hover:bg-white/40 dark:hover:bg-primary/10 transition-colors"
                aria-label="Select piece count"
              >
                {choices.length === 0 && <option value={0}>… pieces</option>}
                {choices.map((c) => (
                  <option key={c.nop} value={c.nop}>
                    {c.nop} pieces ({c.rows}×{c.cols})
                  </option>
                ))}
              </select>
              <span className="hidden sm:inline">•</span>
              <span
                className={cn(
                  'hidden sm:inline px-2 py-0.5 rounded text-xs font-medium',
                  puzzle.difficulty === 'easy' && 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
                  puzzle.difficulty === 'medium' && 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
                  puzzle.difficulty === 'hard' && 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
                  puzzle.difficulty === 'expert' && 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300'
                )}
              >
                {puzzle.difficulty}
              </span>
              {recordingState !== 'waiting' && (
                <span
                  className={cn(
                    'hidden rounded px-2 py-0.5 text-xs font-semibold 2xl:inline',
                    recordingState === 'recording' || recordingState === 'verified'
                      ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                      : (recordingState === 'connecting' || recordingState === 'saving')
                        ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
                  )}
                >
                  {recordingState === 'recording'
                    ? serverResult
                      ? 'Result recorded'
                      : rotationOn
                        ? 'Completion recording · unranked'
                        : 'Score recording'
                    : recordingState === 'verified'
                      ? 'Verified · not ranked'
                    : recordingState === 'saving'
                      ? 'Saving result…'
                    : recordingState === 'connecting'
                      ? 'Connecting score…'
                      : recordingState === 'failed'
                        ? 'Local mode · score sync failed'
                        : pendingSave
                          ? 'Local resume · not ranked'
                          : 'Local mode · not ranked'}
                </span>
              )}
            </div>
          </div>

          <div className="flex min-w-0 flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-2.5">
            {/* Group 1: View / Reference Tools */}
            <div
              role="group"
              aria-label="Reference tools"
              className="flex items-center gap-0.5 rounded-xl border border-border/70 bg-secondary/50 p-1 dark:border-white/10 dark:bg-white/[0.04]"
            >
              <Tooltip side="bottom" label={showPreview ? 'Hide ghost image' : 'Show ghost image'} shortcut="P">
                <button
                  type="button"
                  onClick={() => setShowPreview((v) => !v)}
                  aria-label="Toggle board ghost image"
                  aria-pressed={showPreview}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-all cursor-pointer',
                    showPreview
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10'
                  )}
                >
                  {showPreview ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
                  <span className="hidden xl:inline">Ghost</span>
                </button>
              </Tooltip>

              <Tooltip side="bottom" label={showMiniPreview ? 'Hide reference photo' : 'Show reference photo'}>
                <button
                  type="button"
                  onClick={() => setShowMiniPreview((v) => !v)}
                  aria-label="Toggle reference photo card"
                  aria-pressed={showMiniPreview}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-all cursor-pointer',
                    showMiniPreview
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10'
                  )}
                >
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden xl:inline">Photo</span>
                </button>
              </Tooltip>
            </div>

            {/* Group 2: Piece Organization Tools */}
            <div
              role="group"
              aria-label="Piece tools"
              className="flex items-center gap-0.5 rounded-xl border border-border/70 bg-secondary/50 p-1 dark:border-white/10 dark:bg-white/[0.04]"
            >
              <Tooltip side="bottom" label={edgesOnly ? 'Show all pieces' : 'Show edge pieces only'} shortcut="E">
                <button
                  type="button"
                  onClick={() => setEdgesOnly((v) => !v)}
                  aria-label="Show edge pieces only"
                  aria-pressed={edgesOnly}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-all cursor-pointer',
                    edgesOnly
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10'
                  )}
                >
                  <Frame className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden xl:inline">Edges</span>
                </button>
              </Tooltip>

              <Tooltip side="bottom" label={trayOpen ? 'Close piece tray' : 'Open piece tray'} shortcut="T">
                <button
                  type="button"
                  onClick={() => setTrayOpen((v) => !v)}
                  disabled={!isReady || isCompleted}
                  aria-label="Toggle piece tray"
                  aria-pressed={trayOpen}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                    trayOpen
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10'
                  )}
                >
                  <PanelBottom className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden xl:inline">Tray</span>
                </button>
              </Tooltip>

              <Tooltip
                side="bottom"
                label={trayOpen ? 'Close tray to tidy pieces on board' : 'Organize & color-sort loose pieces'}
              >
                <button
                  type="button"
                  onClick={() => gameRef.current?.tidyUnsolved({ edgesOnly, sortByColor: true })}
                  disabled={!isReady || isCompleted || trayOpen}
                  aria-label="Organize and color-sort loose pieces"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-muted-foreground transition-all hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden xl:inline">Tidy</span>
                </button>
              </Tooltip>

              {rotationOn && (
                <Tooltip side="bottom" label="Rotate active piece" shortcut="R">
                  <button
                    type="button"
                    onClick={() => gameRef.current?.rotateSelected(1)}
                    disabled={!isReady || !isPlaying || isCompleted}
                    aria-label="Rotate piece clockwise"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-muted-foreground transition-all hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <RotateCw className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden 2xl:inline">Rotate</span>
                  </button>
                </Tooltip>
              )}
            </div>

            {/* Group 3: Canvas / Viewport Controls */}
            <div
              role="group"
              aria-label="Canvas controls"
              className="flex items-center gap-0.5 rounded-xl border border-border/70 bg-secondary/50 p-1 dark:border-white/10 dark:bg-white/[0.04]"
            >
              <Tooltip side="bottom" label="Zoom out">
                <button
                  type="button"
                  onClick={() => gameRef.current?.zoomOut()}
                  disabled={!isReady || isCompleted}
                  aria-label="Zoom out"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-all hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
              </Tooltip>

              <Tooltip side="bottom" label="Fit puzzle to screen" shortcut="F">
                <button
                  type="button"
                  onClick={() => gameRef.current?.fitWorld()}
                  disabled={!isReady || isCompleted}
                  aria-label="Fit puzzle to screen"
                  className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted-foreground transition-all hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">Fit</span>
                </button>
              </Tooltip>

              <Tooltip side="bottom" label="Zoom in">
                <button
                  type="button"
                  onClick={() => gameRef.current?.zoomIn()}
                  disabled={!isReady || isCompleted}
                  aria-label="Zoom in"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-all hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </Tooltip>

              <span className="mx-0.5 h-4 w-px bg-border/80 dark:bg-white/15" aria-hidden="true" />

              <Tooltip
                side="bottom"
                label={focusMode ? 'Exit full screen' : 'Full screen'}
                shortcut={focusMode ? 'Esc' : undefined}
              >
                <button
                  type="button"
                  onClick={toggleFocusMode}
                  aria-label={focusMode ? 'Exit full screen' : 'Enter full screen'}
                  aria-pressed={focusMode}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-all cursor-pointer',
                    focusMode
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-card/80 hover:text-foreground dark:hover:bg-white/10'
                  )}
                >
                  {focusMode ? <Minimize className="h-3.5 w-3.5 shrink-0" /> : <Maximize className="h-3.5 w-3.5 shrink-0" />}
                  <span className="hidden 2xl:inline">{focusMode ? 'Exit' : 'Full'}</span>
                </button>
              </Tooltip>
            </div>

            {/* Group 4: Options Popover */}
            <div ref={optionsMenuRef} className="relative">
              <Tooltip side="bottom" align="end" label="Board mat, audio, rotation & reset">
                <button
                  type="button"
                  onClick={() => setOptionsOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={optionsOpen}
                  aria-label="Puzzle options"
                  className={cn(
                    'inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-all cursor-pointer',
                    optionsOpen
                      ? 'border-primary/40 bg-primary/10 text-primary dark:bg-primary/20'
                      : 'border-border/70 bg-secondary/50 text-foreground hover:bg-secondary dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/10'
                  )}
                >
                  <SlidersHorizontal className="h-4 w-4 shrink-0" />
                  <span className="hidden 2xl:inline">Options</span>
                </button>
              </Tooltip>

              {optionsOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-2 z-[1100] w-72 rounded-2xl border border-border bg-card p-2 shadow-xl dark:border-white/15 dark:bg-[#13131a]"
                >
                  {/* Board Mat */}
                  <div className="px-2 py-1.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <Palette className="h-3.5 w-3.5" />
                      <span>Board Mat</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {BOARD_MAT_OPTIONS.map((mat) => {
                        const active = boardSurface === mat.id
                        return (
                          <button
                            key={mat.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={active}
                            onClick={() => selectBoardSurface(mat.id)}
                            className={cn(
                              'flex flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-[11px] transition-colors cursor-pointer',
                              active
                                ? 'border-primary bg-primary/10 text-foreground font-semibold'
                                : 'border-border/60 bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-foreground dark:border-white/10 dark:bg-white/[0.03]'
                            )}
                          >
                            <span className={cn('h-4 w-4 rounded-full border', mat.swatch)} />
                            <span>{mat.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div className="my-1.5 border-t border-border/70 dark:border-white/10" />

                  {/* Sound Effects */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={toggleMute}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-secondary dark:hover:bg-white/10 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 font-medium">
                      {muted ? (
                        <VolumeX className="h-4 w-4 text-muted-foreground" />
                      ) : (
                        <Volume2 className="h-4 w-4 text-primary" />
                      )}
                      <span>Sound Effects</span>
                    </span>
                    <span
                      className={cn(
                        'rounded-md px-2 py-0.5 text-[11px] font-semibold',
                        muted
                          ? 'bg-secondary text-muted-foreground'
                          : 'bg-primary/10 text-primary'
                      )}
                    >
                      {muted ? 'Muted' : 'On'}
                    </span>
                  </button>

                  {/* Piece Rotation */}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isDaily}
                    onClick={() => {
                      setOptionsOpen(false)
                      toggleRotation()
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-secondary dark:hover:bg-white/10 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <span className="flex items-center gap-2.5 text-left">
                      <RefreshCw
                        className={cn(
                          'h-4 w-4 shrink-0',
                          rotationOn ? 'text-primary' : 'text-muted-foreground'
                        )}
                      />
                      <span>
                        <span className="block font-medium leading-tight">Piece Rotation</span>
                        <span className="block text-[11px] text-muted-foreground">
                          {isDaily ? 'Disabled in daily' : 'R key / right-click'}
                        </span>
                      </span>
                    </span>
                    <span
                      className={cn(
                        'rounded-md px-2 py-0.5 text-[11px] font-semibold',
                        rotationOn
                          ? 'bg-primary/10 text-primary'
                          : 'bg-secondary text-muted-foreground'
                      )}
                    >
                      {rotationOn ? 'On' : 'Off'}
                    </span>
                  </button>

                  <div className="my-1.5 border-t border-border/70 dark:border-white/10" />

                  {/* Scatter Loose Pieces */}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!isReady || isCompleted}
                    onClick={() => {
                      setOptionsOpen(false)
                      gameRef.current?.scatter(true)
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary dark:hover:bg-white/10 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Shuffle className="h-4 w-4 text-muted-foreground" />
                    <span>Scatter loose pieces</span>
                  </button>

                  {/* Restart Puzzle */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOptionsOpen(false)
                      requestRestart()
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Restart puzzle</span>
                  </button>
                </div>
              )}
            </div>

            <span className="hidden sm:block h-6 w-px bg-border/70 dark:bg-white/10" aria-hidden="true" />

            {/* Group 4: Session Status + Primary Action */}
            <div className="flex items-center gap-2">
              {/* Timer */}
              <div className="flex shrink-0 items-center gap-2 bg-secondary/80 dark:bg-[#0f172a] border border-border/60 dark:border-primary/35 px-3 py-1.5 rounded-xl shadow-sm dark:shadow-[0_0_0_1px_rgba(96,165,250,0.12)]">
                <Clock className="h-4 w-4 text-primary dark:text-primary" />
                <span className="text-base sm:text-lg font-mono font-extrabold text-foreground dark:text-white tabular-nums tracking-tight dark:drop-shadow-[0_0_6px_rgba(255,255,255,0.18)]">
                  {formatTime(timer)}
                </span>
              </div>

              {/* Progress - Circular */}
              <div className="hidden sm:flex items-center">
                <div className="relative w-10 h-10">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 44 44">
                    <circle cx="22" cy="22" r="18" fill="none" stroke="currentColor" strokeWidth="4" className="text-secondary dark:text-white/15" />
                    <circle
                      cx="22" cy="22" r="18" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round"
                      className="text-primary transition-all duration-500 drop-shadow-[0_0_6px_rgba(96,165,250,0.5)]"
                      style={{
                        strokeDasharray: `${2 * Math.PI * 18}`,
                        strokeDashoffset: `${2 * Math.PI * 18 * (1 - progress / 100)}`,
                      }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-[11px] font-bold text-foreground tabular-nums">{progress}</span>
                  </div>
                </div>
              </div>

              <Tooltip
                side="bottom"
                align="end"
                label={isPlaying ? 'Pause timer' : 'Resume game'}
                shortcut="Space"
              >
                {!isPlaying ? (
                  <Button
                    onClick={togglePause}
                    size="sm"
                    className="btn-shine shadow-md shadow-primary/20 dark:shadow-primary/30"
                    disabled={!isReady || isCompleted}
                  >
                    <Play className="h-4 w-4 mr-1" />
                    Start
                  </Button>
                ) : (
                  <Button
                    onClick={togglePause}
                    variant="outline"
                    size="sm"
                    className="bg-secondary/60 text-foreground border-border/60 hover:bg-secondary dark:bg-white/[0.06] dark:text-white dark:border-white/15 dark:hover:bg-white/10 dark:hover:border-white/25"
                  >
                    <Pause className="h-4 w-4 mr-1" />
                    Pause
                  </Button>
                )}
              </Tooltip>
            </div>
          </div>
        </div>
      </header>

      {/* Game Area */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div
          ref={canvasWrapRef}
          className={cn(
            'relative flex-1 w-full min-h-0 overflow-hidden transition-colors',
            !trayOpen && 'rounded-b-2xl shadow-lg',
            boardSurface === 'felt'
              ? 'board-mat-felt'
              : boardSurface === 'baize'
                ? 'board-mat-baize'
                : boardSurface === 'linen'
                  ? 'board-mat-linen'
                  : 'bg-card dark:bg-[#13131a]'
          )}
        >
          <PuzzleCanvas
            ref={gameRef}
            className="absolute inset-0"
            subject={subject}
            choice={choice}
            seed={seed}
            rotationEnabled={rotationOn}
            showPreview={showPreview}
            edgesOnly={edgesOnly}
            save={pendingSave}
            onProgress={setProgress}
            onComplete={handleComplete}
            onMove={setMoves}
            onDirty={scheduleSave}
            onTrayChange={() => setTrayVersion((v) => v + 1)}
            onReady={handleReady}
          />

          {/* 悬浮高清参考图卡片 */}
          {showMiniPreview && subject && isReady && !isCompleted && (
            <div className="absolute bottom-3 right-3 z-[900] w-40 sm:w-52 overflow-hidden rounded-xl border border-border bg-card/95 p-1.5 shadow-xl backdrop-blur-md dark:border-white/15 dark:bg-[#13131a]/95">
              <div className="mb-1 flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold text-muted-foreground">Reference</span>
                <button
                  type="button"
                  onClick={() => setShowMiniPreview(false)}
                  aria-label="Close reference photo"
                  className="rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-muted">
                {puzzle.image_url ? (
                  <Image
                    src={puzzle.image_url}
                    alt={`${puzzle.title} reference`}
                    fill
                    unoptimized
                    sizes="208px"
                    className="object-contain"
                  />
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={subject.canvas.toDataURL('image/jpeg', 0.8)}
                    alt="Puzzle reference"
                    className="h-full w-full object-contain"
                  />
                )}
              </div>
            </div>
          )}

          {/* 暂停遮罩 */}
          {isReady && !isPlaying && !isCompleted && !resumeCandidate && (
            <div className="absolute inset-0 bg-black/50 backdrop-blur-md flex items-center justify-center z-[1200]">
              <button
                onClick={togglePause}
                className="flex flex-col items-center gap-3 text-white/90 hover:text-white transition-colors cursor-pointer"
              >
                <span className="w-20 h-20 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
                  <Play className="w-9 h-9 ml-1" />
                </span>
                <span className="text-sm font-medium">Paused · Click to resume</span>
              </button>
            </div>
          )}

          {/* Loading overlay until engine ready */}
          {!isReady && !resumeCandidate && (
            <div className="absolute inset-0 bg-card/80 dark:bg-[#13131a]/90 backdrop-blur-sm flex items-center justify-center">
              <div className="text-center">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary border-t-transparent mx-auto mb-4" />
                <p className="text-muted-foreground">Preparing puzzle...</p>
              </div>
            </div>
          )}

          {/* 续玩对话框 */}
          {resumeCandidate && (
            <ResumeDialog
              elapsed={resumeCandidate.elapsed}
              moves={resumeCandidate.moves}
              nop={resumeCandidate.nop}
              onResume={resumeFromSave}
              onRestart={restartFresh}
            />
          )}

          {/* 重置确认弹窗 */}
          {showRestartConfirm && (
            <div className="absolute inset-0 z-[1500] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
              <Card
                role="dialog"
                aria-modal="true"
                aria-label="Confirm restart"
                className="w-full max-w-sm border border-border bg-card shadow-2xl animate-fade-in dark:border-white/10"
              >
                <CardContent className="space-y-4 p-6 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                    <RotateCcw className="h-6 w-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-foreground">Restart this puzzle?</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Your current progress ({progress}% · {moves} moves) will be cleared.
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <Button
                      variant="outline"
                      onClick={() => setShowRestartConfirm(false)}
                      className="flex-1"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={resetGame}
                      className="flex-1 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                      Restart Puzzle
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Completion Modal */}
          {isCompleted && (
            <div className="absolute inset-0 z-[1500] flex items-start justify-center overflow-y-auto bg-black/65 p-3 backdrop-blur-sm sm:items-center">
              <Card
                role="dialog"
                aria-modal="true"
                aria-label="Puzzle results"
                className="relative my-auto w-full max-w-[32rem] overflow-hidden rounded-[1.75rem] border border-white/50 bg-card shadow-[0_28px_90px_rgba(0,0,0,0.38)] animate-fade-in dark:border-white/10 dark:bg-card"
              >
                <button
                  onClick={() => setIsCompleted(false)}
                  className="absolute right-1 top-1 z-10 rounded-full p-2 text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground dark:hover:bg-white/10"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </button>

                <CardContent className="space-y-3 px-5 pb-4 pt-5 text-center sm:px-8">
                  {completedImageUrl && (
                    <div className="relative aspect-[16/8.6] overflow-hidden rounded-xl border-[6px] border-card bg-secondary shadow-[0_10px_24px_-14px_rgba(47,74,58,0.65)] ring-1 ring-border dark:ring-white/10">
                      <Image
                        src={completedImageUrl}
                        alt={`Completed ${puzzle.title} puzzle`}
                        fill
                        unoptimized
                        sizes="(max-width: 640px) calc(100vw - 3.5rem), 512px"
                        className="object-cover"
                      />
                    </div>
                  )}

                  <div className="pt-1">
                    <p className="font-mono text-5xl font-black leading-none tracking-tight text-primary tabular-nums sm:text-6xl">
                      {formatTime(timer)}
                    </p>
                    <p className="mt-1 text-sm font-medium text-muted-foreground">Completion Time</p>
                  </div>

                  <div className="grid grid-cols-3 divide-x divide-border border-y border-border py-2 dark:divide-white/10 dark:border-white/10">
                    <div>
                      <p className="text-2xl font-extrabold leading-tight text-foreground sm:text-3xl">{pieceCount}</p>
                      <p className="text-xs font-medium text-muted-foreground sm:text-sm">Pieces</p>
                    </div>
                    <div>
                      <p className="text-2xl font-extrabold leading-tight text-foreground sm:text-3xl">{moves}</p>
                      <p className="text-xs font-medium text-muted-foreground sm:text-sm">Moves</p>
                    </div>
                    <div className="flex flex-col items-center justify-center">
                      <div className="flex gap-0.5" aria-label={`${calculateStars()} out of 3 stars`}>
                        {[...Array(3)].map((_, i) => (
                          <Star
                            key={i}
                            className={cn(
                              'h-5 w-5 sm:h-6 sm:w-6',
                              i < calculateStars()
                                ? 'fill-[#f2ae19] text-[#f2ae19] drop-shadow-[0_3px_4px_rgba(185,138,47,0.24)]'
                                : 'fill-secondary text-border dark:fill-white/5 dark:text-white/15'
                            )}
                            strokeWidth={1.8}
                          />
                        ))}
                      </div>
                      <p className="mt-1 text-xs font-medium text-muted-foreground sm:text-sm">Stars</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground sm:text-sm">
                    <Info className="h-4 w-4 shrink-0" />
                    {user ? (
                      <span>
                        {recordingState === 'saving'
                          ? 'Saving your result…'
                          : serverResult?.ranked
                            ? 'Result verified and added to the leaderboard.'
                            : recordingState === 'failed'
                              ? 'Your result could not be saved to the leaderboard.'
                              : serverResult
                                ? 'Completion recorded. Rotation games are not ranked.'
                                : pendingSave
                                  ? 'Resumed local games without a server session are not ranked. Start a new game to set a record.'
                                  : 'This game is not eligible for the leaderboard.'}
                        {serverResult?.ranked && (
                          <Link href={`/puzzle/${puzzle.slug}?pieces=${pieceCount}`} className="ml-2 font-semibold text-primary underline">
                            View leaderboard
                          </Link>
                        )}
                        {recordingState === 'failed' && serverSessionRef.current && (
                          <button type="button" className="ml-2 font-semibold text-primary underline" onClick={() => void submitCompletion(moves)}>
                            Retry saving
                          </button>
                        )}
                      </span>
                    ) : (
                      <span>
                        <Link
                          href={loginHref}
                          className="font-semibold text-primary underline decoration-primary/35 underline-offset-4 transition-colors hover:text-accent hover:decoration-accent/50"
                        >
                          Log in
                        </Link>{' '}
                        to save your record and track your progress.
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-[0.95fr_1.35fr] gap-3 pt-1">
                    <Button
                      onClick={resetGame}
                      variant="outline"
                      size="lg"
                      className="w-full bg-transparent font-semibold"
                    >
                      <RotateCcw className="mr-2 h-4 w-4" />
                      Replay Puzzle
                    </Button>
                    <Button
                      onClick={() =>
                        router.push(
                          nextPuzzle
                            ? `/play/${nextPuzzle.slug}?pieces=${pieceCount || nextPuzzle.piece_count}`
                            : '/explore/weekly'
                        )
                      }
                      size="lg"
                      className="btn-shine w-full text-base font-bold shadow-lg shadow-primary/20"
                    >
                      {nextPuzzle ? 'Next Puzzle' : 'Explore More'}
                      <ChevronRight className="ml-2 h-5 w-5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>

        {/* 底部可折叠拼块托盘 */}
        {trayOpen && isReady && !isCompleted && (
          <PieceTray
            trayRef={trayRef}
            items={trayItems}
            edgesOnly={edgesOnly}
            onEdgesOnlyChange={setEdgesOnly}
            drawThumbnail={(pieceId, canvas) =>
              gameRef.current?.drawPieceThumbnail(pieceId, canvas) ?? false
            }
            onTakePiece={(pieceId, cx, cy) => {
              gameRef.current?.takePieceFromTray(pieceId, cx, cy)
            }}
            onClose={() => setTrayOpen(false)}
          />
        )}
      </div>
    </div>
  )
}

export default function PlayPuzzlePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[calc(100dvh-4rem)] bg-muted dark:bg-[#08080c] flex items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary border-t-transparent" />
        </div>
      }
    >
      <PlayPuzzleContent />
    </Suspense>
  )
}
