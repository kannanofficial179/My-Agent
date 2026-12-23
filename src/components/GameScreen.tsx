import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FlipVertical2, Undo2, Lightbulb, Flag, Handshake, Pause, Play, RotateCcw, Download, Copy, ChevronsLeft, ChevronLeft,
  ChevronRight, ChevronsRight, Cpu, Microscope, Trophy,
} from 'lucide-react'
import { Chess } from 'chess.js'
import { Board } from './Board'
import { Badge, Button, Card, Modal, Spinner, cx } from './ui'
import { useGameSession } from '@/lib/useGameSession'
import type { GameRecord } from '@/db/types'
import { fmtClock } from '@/lib/game'
import { PIECE_VALUE, reasonText } from '@/lib/chessUtils'
import { downloadText } from '@/db/backup'
import { evalLabel } from '@/lib/analysis'
import { PERSONALITIES } from '@/engine/difficulty'

const START_COUNTS: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 }
const GLYPH: Record<string, [string, string]> = { p: ['♙', '♟'], n: ['♘', '♞'], b: ['♗', '♝'], r: ['♖', '♜'], q: ['♕', '♛'] }

function captured(fen: string) {
  const c = new Chess(fen)
  const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } } as Record<'w' | 'b', Record<string, number>>
  for (const row of c.board()) for (const p of row) if (p && p.type !== 'k') have[p.color][p.type]++
  const lostBy = (color: 'w' | 'b') => Object.entries(START_COUNTS).flatMap(([t, n]) => Array(Math.max(0, n - have[color][t])).fill(t) as string[])
  const val = (color: 'w' | 'b') => Object.entries(have[color]).reduce((a, [t, n]) => a + PIECE_VALUE[t as 'p'] * n, 0)
  return { whiteLost: lostBy('w'), blackLost: lostBy('b'), diff: val('w') - val('b') }
}

function PlayerBar({ name, sub, color, clock, active, lost, advantage }: { name: string; sub?: string; color: 'w' | 'b'; clock: number | null; active: boolean; lost: string[]; advantage: number }) {
  return (
    <div className={cx('flex items-center justify-between rounded-xl px-3 py-2 transition', active ? 'bg-surface-2' : 'bg-transparent')}>
      <div className="flex min-w-0 items-center gap-3">
        <div className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-lg', color === 'w' ? 'bg-white text-black' : 'bg-black text-white ring-1 ring-line')}>{color === 'w' ? '♔' : '♚'}</div>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{name}</div>
          <div className="flex h-4 min-w-0 items-center gap-0.5 text-sm leading-none text-muted">
            {sub && <span className="mr-1 min-w-0 truncate text-xs">{sub}</span>}
            <span className="flex shrink-0 items-center">{lost.map((t, i) => <span key={i} className="-mr-0.5">{GLYPH[t][color === 'w' ? 1 : 0]}</span>)}</span>
            {advantage > 0 && <span className="ml-1.5 shrink-0 text-xs text-ink">+{advantage}</span>}
          </div>
        </div>
      </div>
      {clock !== null && (
        <div className={cx('rounded-lg px-3 py-1 font-mono text-xl tabular-nums', active ? 'bg-ink text-bg' : 'bg-surface-3 text-muted', clock < 10_000 && active && 'bg-bad text-white')} aria-label={`${color === 'w' ? 'White' : 'Black'} clock`}>
          {fmtClock(clock)}
        </div>
      )}
    </div>
  )
}

export function GameScreen({ initial, onNewGame, onRematch }: { initial: GameRecord; onNewGame: () => void; onRematch: () => void }) {
  const s = useGameSession(initial)
  const nav = useNavigate()
  const { game } = s
  const [flipped, setFlipped] = useState(game.playerColor === 'b')
  const [confirm, setConfirm] = useState<null | 'resign' | 'draw'>(null)
  const [copied, setCopied] = useState('')
  const listRef = useRef<HTMLOListElement>(null)
  const orientation = flipped ? 'black' : 'white'
  const cap = useMemo(() => captured(s.viewFen), [s.viewFen])
  const rated = game.rated && game.mode === 'ai'
  const ply = s.viewPly ?? game.sans.length
  const latest = s.viewPly === null

  useEffect(() => { const l = listRef.current; const el = l?.querySelector<HTMLElement>('[aria-current="true"]'); if (l && el) l.scrollTop = Math.max(0, el.offsetTop - l.clientHeight + el.offsetHeight + 8) }, [ply])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
      if (e.key === 'ArrowLeft') s.setViewPly(Math.max(0, ply - 1))
      if (e.key === 'ArrowRight') s.setViewPly(ply + 1 >= game.sans.length ? null : ply + 1)
      if (e.key === 'ArrowUp') s.setViewPly(0)
      if (e.key === 'ArrowDown') s.setViewPly(null)
      if (e.key === 'f') setFlipped((f) => !f)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const topColor = flipped ? 'w' : 'b'
  const bottomColor = flipped ? 'b' : 'w'
  const info = (c: 'w' | 'b') => {
    const p = c === 'w' ? game.white : game.black
    const lvl = p.kind === 'ai' ? s.level : null
    return { name: p.name.replace(/^Stockfish/, 'Intelligence'), sub: p.kind === 'ai' && lvl ? `Level ${lvl.id} · ${lvl.name}` : undefined }
  }
  const lostBy = (c: 'w' | 'b') => (c === 'w' ? cap.blackLost : cap.whiteLost)  // pieces of the opponent that `c` has captured
  const advFor = (c: 'w' | 'b') => Math.max(0, c === 'w' ? cap.diff : -cap.diff)
  const pairs: [string, string | undefined][] = []
  for (let i = 0; i < game.sans.length; i += 2) pairs.push([game.sans[i], game.sans[i + 1]])
  const lastIsAi = s.aiColor && s.turn === s.aiColor

  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 1500) } catch { setCopied('failed') }
  }
  const personality = PERSONALITIES.find((p) => p.id === (s.aiColor === 'w' ? game.white : game.black).personality)

  const arrows = s.hint ? (s.hint.stage === 2 ? [{ from: s.hint.uci.slice(0, 2), to: s.hint.uci.slice(2, 4) }] : []) : []
  const highlights = s.hint?.stage === 1 ? { [s.hint.uci.slice(0, 2)]: 'rgba(74,222,128,.55)' } : undefined

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,640px)_minmax(320px,1fr)]">
      <div className="board-fit-game mx-auto w-full space-y-2">
        <PlayerBar {...info(topColor)} color={topColor} clock={s.clockMs ? s.clockMs[topColor] : null} active={s.active && s.turn === topColor} lost={lostBy(topColor)} advantage={advFor(topColor)} />
        <div className="relative">
          <Board
            fen={s.viewFen} orientation={orientation}
            movable={s.active && !s.paused && latest ? (game.mode === 'local' ? 'both' : game.playerColor ?? false) : false}
            onMove={s.onUserMove} lastMove={s.viewMove} arrows={arrows} highlights={highlights}
            label={`Chess board, ${s.turn === 'w' ? 'White' : 'Black'} to move`}
          />
          {s.paused && (
            <div className="absolute inset-0 z-10 grid place-items-center rounded-xl bg-black/70 backdrop-blur-md">
              <div className="text-center"><Pause className="mx-auto mb-2" /><div className="text-xl font-semibold">Game paused</div><Button className="mt-3" variant="primary" onClick={s.togglePause} icon={<Play size={16} />}>Resume</Button></div>
            </div>
          )}
        </div>
        <PlayerBar {...info(bottomColor)} color={bottomColor} clock={s.clockMs ? s.clockMs[bottomColor] : null} active={s.active && s.turn === bottomColor} lost={lostBy(bottomColor)} advantage={advFor(bottomColor)} />
        <div className="flex items-center justify-center gap-1" role="toolbar" aria-label="Move navigation">
          <Button size="sm" variant="ghost" aria-label="First move" onClick={() => s.setViewPly(0)} icon={<ChevronsLeft size={16} />} />
          <Button size="sm" variant="ghost" aria-label="Previous move" onClick={() => s.setViewPly(Math.max(0, ply - 1))} icon={<ChevronLeft size={16} />} />
          <Button size="sm" variant="ghost" aria-label="Next move" onClick={() => s.setViewPly(ply + 1 >= game.sans.length ? null : ply + 1)} icon={<ChevronRight size={16} />} />
          <Button size="sm" variant="ghost" aria-label="Latest move" onClick={() => s.setViewPly(null)} icon={<ChevronsRight size={16} />} />
        </div>
      </div>

      <div className="space-y-4">
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {game.mode === 'ai' && <Badge tone="accent"><Cpu size={12} /> {s.level?.name}{personality ? ` · ${personality.name}` : ''}</Badge>}
              {game.mode === 'local' && <Badge tone="accent">Pass &amp; play</Badge>}
              {rated ? <Badge tone="gold">Rated</Badge> : <Badge>Casual</Badge>}
            </div>
            <div className="text-sm text-muted">
              {game.status === 'finished' ? reasonText(game.reason, game.result) : s.turn === 'w' ? 'White to move' : 'Black to move'}
            </div>
          </div>
          {game.status === 'active' && lastIsAi && s.thinking && !s.paused && (
            <div className="flex items-center justify-between rounded-2xl bg-surface-2 px-3 py-2">
              <Spinner label="Opponent is thinking…" />
              {!rated && s.thinking.depth !== undefined && <span className="font-mono text-xs text-muted">depth {s.thinking.depth} · {evalLabel(s.thinking.cp ?? 0)}</span>}
            </div>
          )}
          {rated && game.status === 'active' && <p className="text-xs text-muted">Rated game: engine evaluation is hidden, and hints and undo are off. Analysis unlocks after the game.</p>}
          {s.hint && <div className="rounded-xl border border-good/30 bg-good/10 px-3 py-2 text-sm">{s.hint.stage === 1 ? 'Hint: look at the highlighted piece. Press Hint again to see where it goes.' : <>Hint: <b>{s.hint.san}</b> is the engine’s top choice.</>}</div>}
          {s.drawNotice && <div className="rounded-2xl bg-surface-2 px-3 py-2 text-sm text-muted" role="status">{s.drawNotice}</div>}

          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setFlipped((f) => !f)} icon={<FlipVertical2 size={15} />}>Flip</Button>
            {game.status === 'active' && <>
              <Button size="sm" onClick={s.togglePause} icon={s.paused ? <Play size={15} /> : <Pause size={15} />}>{s.paused ? 'Resume' : 'Pause'}</Button>
              {game.mode === 'ai' && <Button size="sm" disabled={rated || s.hintBusy} onClick={s.requestHint} icon={<Lightbulb size={15} />} title={rated ? 'Not available in rated games' : 'Ask the engine for a hint (makes the game casual)'}>{s.hintBusy ? 'Thinking…' : 'Hint'}</Button>}
              <Button size="sm" disabled={rated || !game.sans.length} onClick={s.undo} icon={<Undo2 size={15} />} title={rated ? 'Not available in rated games' : 'Take back your last move'}>Undo</Button>
              <Button size="sm" onClick={() => (game.mode === 'ai' ? s.offerDrawToAi() : setConfirm('draw'))} icon={<Handshake size={15} />}>Draw</Button>
              <Button size="sm" variant="danger" onClick={() => (s.settings.confirmResign ? setConfirm('resign') : s.resign())} icon={<Flag size={15} />}>Resign</Button>
            </>}
            <Button size="sm" onClick={onRematch} icon={<RotateCcw size={15} />}>{game.status === 'active' ? 'Restart' : 'Rematch'}</Button>
          </div>
        </Card>

        <Card className="p-0">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">Moves</h2>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => copy('fen', s.viewFen)} icon={<Copy size={14} />}>{copied === 'fen' ? 'Copied' : 'FEN'}</Button>
              <Button size="sm" variant="ghost" onClick={() => downloadText(`game-${game.id.slice(0, 8)}.pgn`, game.pgn || '', 'application/x-chess-pgn')} icon={<Download size={14} />}>PGN</Button>
            </div>
          </div>
          <ol ref={listRef} className="relative grid max-h-72 grid-cols-[2.5rem_1fr_1fr] content-start gap-y-0.5 overflow-auto p-2 text-sm" aria-label="Move list">
            {pairs.length === 0 && <li className="col-span-3 p-4 text-center text-muted">No moves yet — make your first move.</li>}
            {pairs.map(([w, b], i) => (
              <li key={i} className="contents">
                <span className="px-2 py-1 text-muted">{i + 1}.</span>
                <button aria-current={ply === i * 2 + 1} onClick={() => s.setViewPly(i * 2 + 1 >= game.sans.length ? null : i * 2 + 1)} className={cx('rounded-md px-2 py-1 text-left font-mono hover:bg-surface-2', ply === i * 2 + 1 && 'bg-accent/25 text-ink')}>{w}</button>
                {b ? <button aria-current={ply === i * 2 + 2} onClick={() => s.setViewPly(i * 2 + 2 >= game.sans.length ? null : i * 2 + 2)} className={cx('rounded-md px-2 py-1 text-left font-mono hover:bg-surface-2', ply === i * 2 + 2 && 'bg-accent/25 text-ink')}>{b}</button> : <span />}
              </li>
            ))}
          </ol>
        </Card>
        {game.status === 'finished' && (
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div><div className="font-medium">{reasonText(game.reason, game.result)}</div>{game.ratingDelta !== undefined && <div className="text-sm text-muted">Local rating {game.ratingDelta >= 0 ? '+' : ''}{game.ratingDelta}</div>}</div>
            <Button variant="primary" onClick={() => nav(`/analysis/${game.id}?run=1`)} icon={<Microscope size={16} />}>Analyse game</Button>
          </Card>
        )}
      </div>

      <Modal open={confirm === 'resign'} onClose={() => setConfirm(null)} title="Resign this game?">
        <p className="text-sm text-muted">This counts as a loss{rated ? ' and affects your local rating' : ''}.</p>
        <div className="mt-4 flex justify-end gap-2"><Button onClick={() => setConfirm(null)}>Keep playing</Button><Button variant="danger" onClick={() => { setConfirm(null); s.resign() }}>Resign</Button></div>
      </Modal>
      <Modal open={confirm === 'draw'} onClose={() => setConfirm(null)} title="Draw offered">
        <p className="text-sm text-muted">{s.turn === 'w' ? 'Black' : 'White'}, do you accept a draw?</p>
        <div className="mt-4 flex justify-end gap-2"><Button onClick={() => setConfirm(null)}>Decline</Button><Button variant="primary" onClick={() => { setConfirm(null); s.agreeDraw() }}>Accept draw</Button></div>
      </Modal>
      <Modal open={s.showResult && game.status === 'finished'} onClose={() => s.setShowResult(false)} title="Game over">
        <div className="text-center">
          <Trophy className="mx-auto mb-2 text-accent" size={36} />
          <div className="font-semibold tracking-tight text-2xl">{reasonText(game.reason, game.result)}</div>
          {game.ratingDelta !== undefined && <div className="mt-1 text-sm text-muted">Local rating {game.ratingDelta >= 0 ? '+' : ''}{game.ratingDelta} → {s.profile?.rating}</div>}
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={() => nav(`/analysis/${game.id}?run=1`)} icon={<Microscope size={16} />}>Analyse game</Button>
            <Button onClick={onRematch} icon={<RotateCcw size={16} />}>Rematch</Button>
            <Button onClick={onNewGame}>New game</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
