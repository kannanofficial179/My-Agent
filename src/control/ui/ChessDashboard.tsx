import { X } from 'lucide-react'
import { useControl } from '../store'

const GLYPH: Record<string, [string, string]> = { p: ['♙', '♟'], n: ['♘', '♞'], b: ['♗', '♝'], r: ['♖', '♜'], q: ['♕', '♛'] }
const STATUS: Record<string, string> = { starting: 'Setting up the game', reading: 'Reading the board', calculating: 'Calculating', moving: 'Moving a piece', verifying: 'Checking the move was accepted', waiting: 'Waiting for the opponent', paused: 'Paused', finished: 'Game over', stopped: 'Stopped', error: 'Stopped (problem)' }

export function ChessDashboard({ running }: { running: boolean }) {
  const c = useControl((s) => s.chess)!
  const explain = useControl((s) => s.prefs.chess.explain)
  const pairs: string[] = []
  for (let i = 0; i < c.sans.length; i += 2) pairs.push(`${i / 2 + 1}. ${c.sans[i]}${c.sans[i + 1] ? ` ${c.sans[i + 1]}` : ''}`)
  const glyphs = (list: string[], bobo: boolean) => list.map((t, i) => <span key={i}>{GLYPH[t][(bobo ? c.side === 'w' : c.side === 'b') ? 1 : 0]}</span>)
  return (
    <div className="glass glass-strong pointer-events-auto w-full max-w-[560px] rounded-2xl p-3.5 text-[13px] shadow-lg" data-testid="chess-dashboard" aria-label="Chess dashboard">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="font-semibold">Bobo ({c.side === 'w' ? 'White' : 'Black'}) vs {c.opponent || '…'}</div>
        {!running && <button onClick={() => useControl.getState().set({ chess: null })} aria-label="Close chess dashboard" className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-surface-2"><X size={14} /></button>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        <dt className="text-muted">Status</dt><dd data-testid="chess-status">{c.result ?? STATUS[c.status] ?? c.status}</dd>
        <dt className="text-muted">Evaluation (for Bobo)</dt><dd>{c.evalText}{c.depth ? ` · depth ${c.depth}` : ''}</dd>
        <dt className="text-muted">Last thinking time</dt><dd>{c.thinkMs ? `${(c.thinkMs / 1000).toFixed(1)} s` : '—'}</dd>
        <dt className="text-muted">Moves played</dt><dd data-testid="chess-moves-count">{c.sans.length}</dd>
        <dt className="text-muted">Captured by Bobo</dt><dd className="text-base leading-none">{c.captured.byBobo.length ? glyphs(c.captured.byBobo, false) : <span className="text-[13px]">—</span>}</dd>
        <dt className="text-muted">Captured by opponent</dt><dd className="text-base leading-none">{c.captured.byOpponent.length ? glyphs(c.captured.byOpponent, true) : <span className="text-[13px]">—</span>}</dd>
      </dl>
      {pairs.length > 0 && <div className="mt-2 max-h-16 overflow-auto rounded-lg bg-surface-2 p-2 font-mono text-[12px] leading-relaxed" aria-label="Move history">{pairs.join('  ')}</div>}
      {explain && c.explanation && <p className="mt-2 text-muted" data-testid="chess-explanation">{c.explanation}</p>}
      {c.error && <p className="mt-2 text-red-500" role="alert">{c.error}</p>}
    </div>
  )
}
