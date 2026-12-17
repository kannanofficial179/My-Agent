import { useMemo, useState, useEffect, useCallback, type CSSProperties } from 'react'
import { Chessboard } from 'react-chessboard'
import { Chess, type Square, type Color } from 'chess.js'
import { useApp } from '@/store/app'

export interface MoveInput { from: Square; to: Square; promotion?: 'q' | 'r' | 'b' | 'n' }

export interface BoardProps {
  fen: string
  orientation?: 'white' | 'black'
  /** Which side(s) the user may move. false = view only. */
  movable?: false | 'w' | 'b' | 'both'
  onMove?: (m: MoveInput) => void
  lastMove?: { from: string; to: string } | null
  arrows?: { from: string; to: string; color?: string }[]
  highlights?: Record<string, string>
  /** Squares to mark with a dot (e.g. threatened squares in training). */
  marks?: string[]
  /** Free-form click handler for training exercises. Receives clicks even when not movable. */
  onSquareClick?: (sq: Square) => void
  hidePieces?: boolean
  label?: string
  /** Hide rank/file labels (small previews). */
  compact?: boolean
}

const BOARD_THEMES = {
  walnut: { light: '#ecdfc6', dark: '#b08f6e' },
  classic: { light: '#f0e6d0', dark: '#c4a478' },
  emerald: { light: '#e9eddc', dark: '#86a583' },
  midnight: { light: '#cfd2d9', dark: '#7d8497' },
  amethyst: { light: '#e4dfee', dark: '#9a8fb8' },
} as const

export function Board({ fen, orientation = 'white', movable = false, onMove, lastMove, arrows, highlights, marks, onSquareClick, hidePieces, label, compact }: BoardProps) {
  const settings = useApp((s) => s.settings)
  const theme = BOARD_THEMES[settings.boardTheme]
  const [selected, setSelected] = useState<Square | null>(null)
  const [pending, setPending] = useState<{ from: Square; to: Square } | null>(null)

  const chess = useMemo(() => { try { return new Chess(fen) } catch { return null } }, [fen])
  useEffect(() => { setSelected(null); setPending(null) }, [fen])

  const canMovePiece = useCallback((color: Color) => {
    if (!movable || !chess) return false
    if (chess.turn() !== color) return false
    return movable === 'both' || movable === color
  }, [movable, chess])

  const legalFrom = useCallback((sq: Square): Square[] => {
    if (!chess) return []
    return chess.moves({ square: sq, verbose: true }).map((m) => m.to)
  }, [chess])

  const tryMove = useCallback((from: Square, to: Square): boolean => {
    if (!chess || !movable) return false
    const piece = chess.get(from)
    if (!piece || !canMovePiece(piece.color)) return false
    const cands = chess.moves({ square: from, verbose: true }).filter((m) => m.to === to)
    if (!cands.length) return false
    if (cands.some((m) => m.promotion)) { setPending({ from, to }); setSelected(null); return true }
    onMove?.({ from, to })
    setSelected(null)
    return true
  }, [chess, movable, canMovePiece, onMove])

  const squareStyles = useMemo(() => {
    const s: Record<string, CSSProperties> = {}
    if (settings.highlightLastMove && lastMove) {
      s[lastMove.from] = { background: 'rgba(214, 178, 96, 0.38)' }
      s[lastMove.to] = { background: 'rgba(214, 178, 96, 0.52)' }
    }
    if (chess?.isCheck()) {
      const k = chess.board().flat().find((p) => p && p.type === 'k' && p.color === chess.turn())
      if (k) s[k.square] = { background: 'radial-gradient(circle, rgba(196,84,74,.85) 0%, rgba(196,84,74,.4) 45%, transparent 75%)' }
    }
    for (const [sq, c] of Object.entries(highlights ?? {})) s[sq] = { ...s[sq], background: c }
    if (selected) {
      s[selected] = { ...s[selected], background: 'rgba(138, 109, 59, 0.42)' }
      if (settings.showLegalMoves) {
        for (const t of legalFrom(selected)) {
          const occupied = !!chess?.get(t)
          s[t] = {
            ...s[t],
            background: occupied
              ? 'radial-gradient(circle, transparent 58%, rgba(32,33,36,.34) 60%, rgba(32,33,36,.34) 74%, transparent 76%)'
              : 'radial-gradient(circle, rgba(32,33,36,.34) 0, rgba(32,33,36,.34) 17%, transparent 19%)',
          }
        }
      }
    }
    for (const m of marks ?? []) s[m] = { ...s[m], boxShadow: 'inset 0 0 0 3px rgba(138,109,59,.85)' }
    return s
  }, [settings, lastMove, chess, selected, legalFrom, highlights, marks])

  const handleSquare = ({ square, piece }: { square: string; piece: { pieceType: string } | null }) => {
    const sq = square as Square
    onSquareClick?.(sq)
    if (!movable || !chess) return
    if (selected && selected !== sq && legalFrom(selected).includes(sq)) { tryMove(selected, sq); return }
    if (piece && chess.get(sq) && canMovePiece(chess.get(sq)!.color)) setSelected(selected === sq ? null : sq)
    else setSelected(null)
  }

  const position = hidePieces ? '8/8/8/8/8/8/8/8 w - - 0 1' : fen
  const promoColor = pending ? chess?.get(pending.from)?.color : undefined

  return (
    <div className="relative w-full select-none" role="application" aria-label={label ?? 'Chess board'}>
      <Chessboard
        options={{
          position,
          boardOrientation: orientation,
          allowDragging: !!movable,
          showAnimations: settings.animations && !settings.reducedMotion,
          animationDurationInMs: 160,
          showNotation: settings.showCoordinates && !compact,
          lightSquareStyle: { backgroundColor: theme.light },
          darkSquareStyle: { backgroundColor: theme.dark },
          boardStyle: { borderRadius: 14, overflow: 'hidden', boxShadow: '0 1px 0 rgba(255,255,255,.5) inset, 0 24px 48px -24px rgba(60,40,20,.45), 0 0 0 1px rgba(60,40,20,.12)' },
          squareStyles,
          arrows: (arrows ?? []).map((a) => ({ startSquare: a.from, endSquare: a.to, color: a.color ?? 'rgba(138,109,59,.85)' })),
          allowDrawingArrows: false,
          canDragPiece: ({ piece }) => {
            if (!movable) return false
            const color = piece.pieceType[0] as Color
            return canMovePiece(color)
          },
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            if (!targetSquare) return false
            return tryMove(sourceSquare as Square, targetSquare as Square)
          },
          onSquareClick: handleSquare,
        }}
      />
      {pending && promoColor && (
        <div className="absolute inset-0 z-20 grid place-items-center rounded-xl bg-black/30 backdrop-blur-md" role="dialog" aria-label="Choose promotion piece">
          <div className="glass flex max-w-[calc(100%-16px)] flex-col items-center gap-1 rounded-2xl p-3"><div className="flex gap-2">
            {(['q', 'r', 'b', 'n'] as const).map((p) => (
              <button
                key={p}
                autoFocus={p === 'q'}
                onClick={() => { onMove?.({ ...pending, promotion: p }); setPending(null) }}
                className="grid h-14 w-14 place-items-center rounded-2xl bg-surface-2 text-4xl text-ink transition hover:bg-surface-3 sm:h-16 sm:w-16"
                aria-label={{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[p]}
              >
                {{ q: promoColor === 'w' ? '♕' : '♛', r: promoColor === 'w' ? '♖' : '♜', b: promoColor === 'w' ? '♗' : '♝', n: promoColor === 'w' ? '♘' : '♞' }[p]}
              </button>
            ))}
            </div>
            <button onClick={() => setPending(null)} className="rounded-xl px-4 py-1.5 text-sm text-muted hover:text-ink">Cancel</button>
          </div>
        </div>
      )}
    </div>
  )
}
