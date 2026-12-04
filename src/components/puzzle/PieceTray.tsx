'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Frame, Palette, PanelBottomClose, Sparkles } from 'lucide-react'
import type { TrayPieceItem } from '@/lib/puzzle/render/pixi-renderer'
import { Tooltip } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export interface PieceTrayProps {
  items: TrayPieceItem[]
  edgesOnly: boolean
  onTakePiece: (pieceId: number, clientX?: number, clientY?: number) => void
  drawThumbnail: (pieceId: number, canvas: HTMLCanvasElement) => boolean
  onClose: () => void
  trayRef?: React.RefObject<HTMLDivElement | null>
}

function TrayThumb({
  pieceId,
  angle,
  drawThumbnail,
  size = 176,
  className,
}: {
  pieceId: number
  angle: number
  drawThumbnail: (pieceId: number, canvas: HTMLCanvasElement) => boolean
  size?: number
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    drawThumbnail(pieceId, canvas)
  }, [pieceId, angle, drawThumbnail])

  return <canvas ref={canvasRef} width={size} height={size} className={className} />
}

export function PieceTray({
  items,
  edgesOnly,
  onTakePiece,
  drawThumbnail,
  onClose,
  trayRef,
}: PieceTrayProps) {
  const [filterEdges, setFilterEdges] = useState(false)
  const [sortByColor, setSortByColor] = useState(true)
  const [dragGhost, setDragGhost] = useState<{
    id: number
    angle: number
    x: number
    y: number
  } | null>(null)

  const activeEdgeFilter = edgesOnly || filterEdges

  const edgeCount = useMemo(
    () => items.reduce((sum, item) => sum + (item.isEdge ? 1 : 0), 0),
    [items]
  )

  useEffect(() => {
    if (filterEdges && !edgesOnly && edgeCount === 0 && items.length > 0) {
      setFilterEdges(false)
    }
  }, [edgeCount, edgesOnly, filterEdges, items.length])

  const visibleItems = useMemo(() => {
    const filtered = activeEdgeFilter ? items.filter((item) => item.isEdge) : items.slice()
    if (sortByColor) {
      filtered.sort((a, b) => a.colorSort - b.colorSort || a.id - b.id)
    } else {
      filtered.sort((a, b) => a.id - b.id)
    }
    return filtered
  }, [activeEdgeFilter, items, sortByColor])

  const startDrag = (item: TrayPieceItem, event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const startX = event.clientX
    const startY = event.clientY
    let draggingOut = false
    let abortedForScroll = false

    const handleMove = (moveEvent: PointerEvent) => {
      if (abortedForScroll) return
      const dx = moveEvent.clientX - startX
      const dy = moveEvent.clientY - startY

      if (!draggingOut) {
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          abortedForScroll = true
          cleanup()
          return
        }
        const trayTop = trayRef?.current?.getBoundingClientRect().top ?? startY
        if (moveEvent.clientY < trayTop - 8 || dy < -22) {
          draggingOut = true
        }
      }

      if (draggingOut) {
        moveEvent.preventDefault()
        setDragGhost({
          id: item.id,
          angle: item.angle,
          x: moveEvent.clientX,
          y: moveEvent.clientY,
        })
      }
    }

    const handleUp = (upEvent: PointerEvent) => {
      cleanup()
      setDragGhost(null)
      if (abortedForScroll) return
      if (draggingOut) {
        onTakePiece(item.id, upEvent.clientX, upEvent.clientY)
        return
      }
      const dist = Math.hypot(upEvent.clientX - startX, upEvent.clientY - startY)
      if (dist < 10) {
        onTakePiece(item.id)
      }
    }

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
      window.removeEventListener('pointercancel', handleUp)
    }

    window.addEventListener('pointermove', handleMove, { passive: false })
    window.addEventListener('pointerup', handleUp)
    window.addEventListener('pointercancel', handleUp)
  }

  return (
    <>
      <div
        ref={trayRef}
        className="relative z-[950] border-t border-border bg-card/95 px-2.5 py-1.5 shadow-[0_-10px_30px_-18px_rgba(30,22,12,0.45)] backdrop-blur-md dark:border-white/10 dark:bg-[#13131a]/95 sm:px-4"
      >
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <div
              role="group"
              aria-label="Filter tray pieces"
              className="flex items-center gap-0.5 rounded-lg border border-border/70 bg-secondary/50 p-0.5 dark:border-white/10 dark:bg-white/[0.04]"
            >
              <button
                type="button"
                onClick={() => setFilterEdges(false)}
                disabled={edgesOnly}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed',
                  !activeEdgeFilter
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground disabled:opacity-50'
                )}
              >
                All ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterEdges(true)}
                disabled={edgeCount === 0 && !activeEdgeFilter}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                  activeEdgeFilter
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Frame className="h-3 w-3" />
                Edges ({edgeCount})
              </button>
            </div>

            <span className="mx-1 h-4 w-px bg-border/80 dark:bg-white/15" aria-hidden="true" />

            <Tooltip
              side="top"
              label={sortByColor ? 'Sorted by color (click for default order)' : 'Sort pieces by color'}
            >
              <button
                type="button"
                onClick={() => {
                  if (filterEdges && edgeCount === 0 && !edgesOnly) {
                    setFilterEdges(false)
                    setSortByColor(true)
                    return
                  }
                  setSortByColor((v) => !v)
                }}
                aria-pressed={sortByColor}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-colors cursor-pointer',
                  sortByColor
                    ? 'border-primary/40 bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                )}
              >
                <Palette className="h-3 w-3" />
                <span>Color Sort</span>
                {sortByColor && <Check className="h-3 w-3" />}
              </button>
            </Tooltip>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-[11px] text-muted-foreground md:inline">
              Tap or drag pieces onto the board · Drag down to store
            </span>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-secondary/60 px-2.5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary dark:border-white/15 dark:bg-white/[0.06]"
              title="Close tray & return pieces to board (T)"
            >
              <PanelBottomClose className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Return to board</span>
            </button>
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <div className="flex h-[76px] items-center justify-center gap-2 text-xs text-muted-foreground sm:h-[88px]">
            <Sparkles className="h-4 w-4 text-accent" />
            <span>
              {items.length === 0
                ? 'All loose pieces are on the board.'
                : edgesOnly
                  ? 'All edge pieces are on the board — press E to show all pieces.'
                  : 'No edge pieces left in the tray.'}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 overflow-x-auto px-0.5 py-1 [scrollbar-width:thin]">
            {visibleItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onPointerDown={(event) => startDrag(item, event)}
                className="group relative flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-lg border border-border/50 bg-secondary/35 p-0.5 transition-all hover:border-primary/60 hover:bg-card hover:shadow-sm active:scale-95 dark:border-white/10 dark:bg-white/[0.04] sm:h-[88px] sm:w-[88px]"
                title="Tap to place on board or drag upward"
              >
                <TrayThumb
                  pieceId={item.id}
                  angle={item.angle}
                  drawThumbnail={drawThumbnail}
                  className="pointer-events-none h-full w-full transition-transform duration-150 group-hover:scale-[1.06]"
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {dragGhost && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[2000] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-accent/40 bg-card/85 p-1 shadow-2xl backdrop-blur-sm"
          style={{ left: dragGhost.x, top: dragGhost.y }}
        >
          <TrayThumb
            pieceId={dragGhost.id}
            angle={dragGhost.angle}
            drawThumbnail={drawThumbnail}
            className="h-20 w-20"
          />
        </div>
      )}
    </>
  )
}
