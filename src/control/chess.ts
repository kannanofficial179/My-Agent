/**
 * Autonomous chess player. Bobo reads the real position from the saved game, asks the real Intelligence engine for a move,
 * checks it is legal, then plays it by clicking the squares on Hobbay's own board. It never trusts a click:
 * every move is verified against the saved game, and it waits for the opponent's real reply before thinking again.
 */
import { Chess, type Square } from 'chess.js'
import { getActiveGame, getGame } from '@/db/db'
import { go } from '@/agent/nav'
import { getAnalysisEngine } from '@/engine/browser'
import type { InfoLine, UciEngine } from '@/engine/uci'
import type { Choice } from '@/adaptive/chessStyle'
import { markBoboGame } from '@/adaptive/boboGames'
import { LEVELS, levelById } from '@/engine/difficulty'
import { replay } from '@/lib/game'
import type { GameRecord } from '@/db/types'
import { NotFound, Stopped, byLabel, byText, click, pause, sleep, square, waitFor } from './driver'
import { confirmFromUser, isPaused } from './engine'
import { registerAction } from './skills'
import { useControl, type ChessView } from './store'
import type { Ctx } from './types'
import { MIN_THINK_MS, THINKING } from './thinking'

let thinkIdx = 0

export type Side = 'w' | 'b'
export interface ChessJob { side: Side; levelId: number; depth: number; moveMs: number; explain: boolean; fresh: boolean; gameId?: string; /** Play Like Me: chooses among the engine's candidates by the person's learned style. */ style?: { pick(fen: string, lines: InfoLine[]): Choice | null } }

/** The two things the agent needs from the outside world — the real UI/db by default, replaceable in tests. */
export interface Hands {
  startGame(ctx: Ctx, side: Side, levelId: number): Promise<GameRecord>
  continueGame(ctx: Ctx): Promise<GameRecord>
  read(): Promise<GameRecord | undefined>
  /** Play from→to on the board (clicking the squares) */
  move(ctx: Ctx, from: string, to: string, promotion?: string): Promise<void>
}
export type Searcher = Pick<UciEngine, 'search' | 'setOption'> & Partial<Pick<UciEngine, 'newGame'>>
export interface Deps { engine: () => Promise<Searcher>; hands: Hands; opponentWaitMs?: number; isPaused?: () => boolean }

const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const
const START_COUNT: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 }

export function capturedPieces(fen: string, side: Side) {
  const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } } as Record<Side, Record<string, number>>
  for (const row of new Chess(fen).board()) for (const p of row) if (p && p.type !== 'k') have[p.color][p.type]++
  const lost = (c: Side) => Object.entries(START_COUNT).flatMap(([t, n]) => Array<string>(Math.max(0, n - have[c][t])).fill(t))
  const opp: Side = side === 'w' ? 'b' : 'w'
  return { byBobo: lost(opp), byOpponent: lost(side) }
}

const evalText = (cp?: number, mate?: number) => (mate !== undefined ? (mate > 0 ? `mate in ${mate}` : `getting mated in ${-mate}`) : cp === undefined ? '—' : `${cp >= 0 ? '+' : ''}${(cp / 100).toFixed(2)}`)

/** A plain-language reason built from facts about the move and the engine's own score — not a claim about "thinking". */
export function explainMove(before: string, uci: string, cp: number | undefined, mate: number | undefined, depth: number): string {
  const c = new Chess(before)
  const m = c.move({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci[4] })
  const bits: string[] = []
  if (m.isKingsideCastle() || m.isQueensideCastle()) bits.push('castles to tidy up the king')
  else if (m.isCapture() || m.isEnPassant()) bits.push(`captures a ${PIECE[m.captured ?? 'p']} with the ${PIECE[m.piece]}${m.isEnPassant() ? ' (en passant)' : ''}`)
  else if (m.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(m.to)) bits.push('takes space in the centre')
  else bits.push(`moves the ${PIECE[m.piece]} to ${m.to}`)
  if (m.promotion) bits.push(`promotes to a ${PIECE[m.promotion]}`)
  if (c.isCheckmate()) bits.push('and it is checkmate')
  else if (c.isCheck()) bits.push('giving check')
  return `${m.san}: ${bits.join(', ')}. Intelligence scores it ${evalText(cp, mate)} for me at depth ${depth}.`
}

function view(p: Partial<ChessView>) {
  const s = useControl.getState()
  s.set({ chess: { ...(s.chess ?? { side: 'w', opponent: '', levelId: 6, status: 'starting', fen: '', sans: [], evalText: '—', thinkMs: 0, depth: 0, captured: { byBobo: [], byOpponent: [] } }), ...p } })
}

const resultText = (g: GameRecord, side: Side) => {
  const won = (g.result === '1-0' && side === 'w') || (g.result === '0-1' && side === 'b')
  const lost = (g.result === '1-0' && side === 'b') || (g.result === '0-1' && side === 'w')
  const how = g.reason ? ` by ${String(g.reason).replace(/_/g, ' ')}` : ''
  return g.result === '1/2-1/2' ? `Draw${how}` : won ? `Bobo won${how}` : lost ? `Bobo lost${how}` : `Game over${how}`
}

async function whileUnpaused(ctx: Ctx, paused: () => boolean = isPaused) {
  if (!paused()) return
  view({ status: 'paused' })
  while (paused()) await sleep(40, ctx.signal)
}

/** Waits for the saved game to change from `len` plies (the opponent's real reply), or to finish. */
async function waitForReply(ctx: Ctx, deps: Deps, len: number): Promise<GameRecord> {
  const limit = Date.now() + (deps.opponentWaitMs ?? 120_000)
  for (;;) {
    if (ctx.signal.aborted) throw new Stopped()
    await whileUnpaused(ctx, deps.isPaused)
    const g = await deps.hands.read()
    if (!g) throw new NotFound('The game is no longer available.')
    if (g.status === 'finished' || g.sans.length !== len) return g
    if (Date.now() > limit) throw new NotFound('The opponent did not reply in time.')
    await sleep(150, ctx.signal)
  }
}

export async function playChess(ctx: Ctx, job: ChessJob, deps: Deps = defaultDeps()): Promise<string> {
  const level = levelById(job.levelId)
  view({ side: job.side, opponent: `Intelligence · ${level.name}`, levelId: level.id, status: 'starting', sans: [], fen: '', evalText: '—', thinkMs: 0, depth: 0, result: undefined, explanation: undefined, error: undefined, captured: { byBobo: [], byOpponent: [] } })
  ctx.border('active'); ctx.activity('Bobo is playing chess')
  let engine: Searcher
  try {
    engine = await deps.engine()
    engine.setOption('UCI_LimitStrength', false); engine.setOption('Skill Level', 20)
    engine.newGame?.()
    ctx.signal.addEventListener('abort', () => (engine as Partial<UciEngine>).stop?.(), { once: true })
  } catch (e) { view({ status: 'error', error: 'The chess engine could not be loaded.' }); throw new Error('The chess engine could not be loaded, so Bobo cannot calculate moves. Nothing was played.') }

  let game = job.fresh ? await deps.hands.startGame(ctx, job.side, job.levelId) : await deps.hands.continueGame(ctx)
  const side: Side = job.fresh ? job.side : (game.playerColor ?? job.side)
  view({ side, gameId: game.id, opponent: (side === 'w' ? game.black : game.white).name })
  markBoboGame(game.id)      // Bobo's own moves must never be learned as the person's style
  let moves = 0
  for (;;) {
    if (ctx.signal.aborted) throw new Stopped()
    await whileUnpaused(ctx, deps.isPaused)
    view({ status: 'reading' }); ctx.activity('Reading the board'); ctx.border('verifying')
    const g = await deps.hands.read()
    if (!g) throw new NotFound('The game is no longer available.')
    game = g
    const rep = replay(game.startFen, game.sans)
    if (!rep.ok) throw new Error('The saved game could not be read, so Bobo stopped instead of guessing.')
    const fen = rep.chess.fen()
    view({ fen, sans: game.sans, captured: capturedPieces(fen, side) })
    if (game.status === 'finished' || rep.chess.isGameOver()) {
      const done = game.status === 'finished' ? game : (await waitForReply(ctx, deps, game.sans.length).catch(() => game))
      const txt = done.status === 'finished' ? resultText(done, side) : rep.chess.isCheckmate() ? 'Checkmate' : rep.chess.isStalemate() ? 'Stalemate — draw' : 'Draw'
      view({ status: 'finished', result: txt }); return `${txt} after ${game.sans.length} moves.`
    }
    if (rep.chess.turn() !== side) {
      view({ status: 'waiting' }); ctx.activity('Waiting for the opponent'); ctx.border('active')
      await waitForReply(ctx, deps, game.sans.length); continue
    }

    // CALCULATE
    view({ status: 'calculating' }); ctx.activity('Thinking'); ctx.border('active')
    const t0 = Date.now()
    const say = () => { const t = THINKING[thinkIdx++ % THINKING.length]; ctx.activity(t); view({ thought: t }) }
    say()
    const ticker = setInterval(say, 550)
    let res
    try {
      res = await engine.search(fen, { depth: job.depth, movetime: job.moveMs, multipv: job.style ? 6 : 1 })
      const left = MIN_THINK_MS[ctx.speed] - (Date.now() - t0)   // never so quick it cannot be followed
      if (left > 0) await sleep(left, ctx.signal)
    } finally { clearInterval(ticker) }
    if (ctx.signal.aborted) throw new Stopped()
    const styled = job.style?.pick(fen, res.lines) ?? null
    const uci = styled?.uci ?? res.bestmove
    if (!uci) throw new Error('The engine found no move in this position.')
    const probe = new Chess(fen)
    let mv
    try { mv = probe.move({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci[4] }) } catch { throw new Error(`The engine suggested ${uci}, which is not legal here. Nothing was played.`) }
    const top = (styled && res.lines.find((l) => l.pv?.[0] === uci)) || res.lines[0]
    const thinkMs = Date.now() - t0
    view({ thought: undefined })
    view({ evalText: evalText(top?.cp, top?.mate), thinkMs, depth: top?.depth ?? 0 })
    await whileUnpaused(ctx, deps.isPaused)

    // never act on a stale position: the saved game must still be exactly what was analysed
    const now = await deps.hands.read()
    if (!now || now.sans.length !== game.sans.length || now.status !== 'active') continue

    // EXECUTE + VERIFY
    view({ status: 'moving' }); ctx.activity(`Playing ${mv.san}`); ctx.border('typing')
    let accepted = false
    for (let attempt = 1; attempt <= 2 && !accepted; attempt++) {
      await deps.hands.move(ctx, mv.from, mv.to, mv.promotion)
      view({ status: 'verifying' }); ctx.border('verifying')
      const until = Date.now() + 4500
      while (Date.now() < until && !accepted) {
        const after = await deps.hands.read()
        if (after && after.sans.length > game.sans.length) {
          if (after.sans[game.sans.length] !== mv.san) throw new Error(`The board recorded ${after.sans[game.sans.length]} instead of ${mv.san}. Bobo stopped.`)
          accepted = true
        } else await sleep(100, ctx.signal)
      }
      // a second click is only safe because the first one demonstrably did not register
    }
    if (!accepted) throw new Error(`The board did not accept ${mv.san}.`)
    moves++
    const why = explainMove(fen, uci, top?.cp, top?.mate, top?.depth ?? 0) + (styled ? ` ${styled.learned ? 'Your style' : 'Not from your style'}: ${styled.why}` : '')
    view({ explanation: why })
    useControl.getState().say(`Bobo played ${mv.san}`)
  }
}

// ---------- the real board ----------
const lvlButton = (id: number) => { const l = LEVELS.find((x) => x.id === id)!; return [...document.querySelectorAll<HTMLElement>('button[aria-pressed]')].find((b) => (b.textContent ?? '').trim().startsWith(`${l.id}. ${l.name}`)) ?? null }
const boardUp = () => !!square('e4') && !!square('a1')

async function openPlay(ctx: Ctx) { if (!(await go('/play'))) throw new NotFound('Could not open the chess page.'); await pause(ctx) }

/** the game being played: once it ends it is no longer "active", but its result must still be readable */
let playing: string | null = null
export const realHands: Hands = {
  async read() {
    if (playing) { const g = await getGame(playing); if (g) return g }
    const a = await getActiveGame(); return a?.mode === 'ai' ? a : undefined
  },
  async startGame(ctx, side, levelId) {
    const before = await getActiveGame()
    if (before?.mode === 'ai' && before.sans.length > 0) {
      const ok = await confirmFromUser(`You have an unfinished chess game (${before.sans.length} moves). Starting a new one moves it to your history as a resignation. Start a new game?`, ctx.signal)
      if (!ok) throw new Error('You chose to keep your unfinished game, so no new game was started.')
    }
    await openPlay(ctx)
    if (boardUp()) { await click(await waitFor(() => byText('New game'), ctx, 'New game'), ctx) ; await sleep(200, ctx.signal) }
    ctx.activity('Choosing the opponent')
    await click(await waitFor(() => lvlButton(levelId), ctx, 'the difficulty options'), ctx)
    const wanted = side === 'w' ? 'White' : 'Black'
    const group = await waitFor(() => document.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Colour"]'), ctx, 'the colour options')
    await click(byText(wanted, group), ctx)
    const rated = [...document.querySelectorAll<HTMLInputElement>('label input[type="checkbox"]')].find((i) => /rated game/i.test(i.closest('label')?.textContent ?? ''))
    if (rated?.checked) await click(rated, ctx)   // Bobo's games must not change your rating
    const t0 = Date.now() - 100
    await click(await waitFor(() => byLabel('Start game') ?? byText('Start game'), ctx, 'the Start game button'), ctx)
    const g = await waitFor(async () => { const a = await getActiveGame(); return a && a.createdAt >= t0 && a.mode === 'ai' ? a : null }, ctx, 'the new game to be saved', 6000)
    await waitFor(boardUp, ctx, 'the board', 6000)
    if (g.playerColor !== side) throw new Error(`The game started with ${g.playerColor === 'w' ? 'White' : 'Black'} for you, not ${wanted}.`)
    if (g.rated) throw new Error('The new game is rated; Bobo will not play a rated game on your account.')
    playing = g.id
    return g
  },
  async continueGame(ctx) {
    const g = await getActiveGame()
    if (!g || g.mode !== 'ai') throw new Error('There is no unfinished chess game to continue. Ask me to play as White or Black to start one.')
    if (!boardUp()) {
      await openPlay(ctx)
      if (!boardUp()) await click(await waitFor(() => byText('Continue'), ctx, 'the Continue button'), ctx)
      await waitFor(boardUp, ctx, 'the board', 6000)
    }
    playing = g.id
    return g
  },
  async move(ctx, from, to, promotion) {
    if (!boardUp()) { const g = await realHands.read(); if (!g || !(await go(`/play?game=${g.id}`))) throw new NotFound('The board is not available.'); await waitFor(boardUp, ctx, 'the board', 6000) }
    const latest = byLabel('Latest move'); if (latest) (latest as HTMLButtonElement).click()   // make sure the live position is showing
    await click(await waitFor(() => square(from), ctx, `square ${from}`), ctx, 'active')
    await click(await waitFor(() => square(to), ctx, `square ${to}`), ctx, 'active')
    if (promotion) {
      const name = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[promotion]!
      const dlg = await waitFor(() => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Choose promotion piece"]'), ctx, 'the promotion choice')
      await click(byLabel(name, dlg), ctx)
    }
  },
}
const defaultDeps = (): Deps => ({ engine: getAnalysisEngine, hands: realHands })

registerAction({
  kind: 'chess.play', module: 'chess', page: () => '/play',
  label: (p) => `Play chess ${p.likeMe ? 'like you, ' : ''}as ${p.side === 'w' ? 'White' : 'Black'}`,
  validate: (p) => (p.side === 'w' || p.side === 'b' ? null : 'Which colour should Bobo play?'),
  async run(ctx, p) {
    const prefs = useControl.getState().prefs.chess
    const adapt = p.likeMe ? await import('@/adaptive/adapt') : null, style = await adapt?.chessPlayer()
    if (typeof style === 'string') throw new Error(style)
    const r = await playChess(ctx, { style, side: p.side as Side, levelId: Number(p.levelId ?? prefs.opponentLevel), depth: prefs.depth, moveMs: prefs.moveMs, explain: prefs.explain, fresh: p.fresh !== false })
    ;(p as { _result?: string })._result = r
    await adapt?.finishedLikeMe()
    return r
  },
  async verify(_ctx, p) {
    const v = useControl.getState().chess
    if (!v || v.status !== 'finished') throw new Error('The game did not reach a result.')
    const g = v.gameId ? await getGame(v.gameId) : undefined
    if (!g || g.status !== 'finished') throw new Error('The saved game is not marked finished.')
    return (p as { _result?: string })._result ?? v.result ?? 'Game finished'
  },
})
