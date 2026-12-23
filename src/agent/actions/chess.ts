import { z } from 'zod'
import { Chess } from 'chess.js'
import { getActiveGame, getGame, listGames, putGame } from '@/db/db'
import type { GameRecord } from '@/db/types'
import { LEVELS, levelById } from '@/engine/difficulty'
import { createMatch, type MatchCfg } from '@/lib/chessMatch'
import { replay } from '@/lib/game'
import { reasonText } from '@/lib/chessUtils'
import { PIECE_NAME } from '@/lib/chessUtils'
import { useApp } from '@/store/app'
import { getChessBridge, waitForChess } from '../bridges'
import { go } from '../nav'
import { defineAction, fail, ok } from './types'

const humanName = () => useApp.getState().profile?.name ?? 'You'
const sideName = (c: 'w' | 'b') => (c === 'w' ? 'White' : 'Black')

interface Snapshot { id: string; fen: string; sans: string[]; playerColor: 'w' | 'b' | null; active: boolean; levelId: number | null; live: boolean }
async function snapshot(): Promise<Snapshot | null> {
  const b = getChessBridge()
  if (b) return { id: b.gameId, fen: b.getFen(), sans: b.getSans(), playerColor: b.getPlayerColor(), active: b.isActive(), levelId: b.getAiLevel(), live: true }
  const g = await getActiveGame()
  if (g && g.mode === 'ai') return { id: g.id, fen: g.fen, sans: g.sans, playerColor: g.playerColor, active: true, levelId: (g.playerColor === 'w' ? g.black : g.white).levelId ?? null, live: false }
  return null
}
/** Make sure the chess screen with this match is open, so the live bridge exists. */
async function ensureLive(id: string) {
  let b = await waitForChess(150, id)
  if (b) return b
  await go(`/play?game=${id}`)
  b = await waitForChess(6000, id)
  return b
}
const asciiBoard = (fen: string) => new Chess(fen).ascii()
const aiReplied = async (id: string, before: number, timeoutMs = 20000): Promise<string | null> => {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    const b = getChessBridge()
    if (!b || b.gameId !== id) return null
    const sans = b.getSans()
    if (sans.length >= before + 2 || !b.isActive()) return sans.length > before + 1 ? sans[sans.length - 1] : null
    await new Promise((r) => setTimeout(r, 120))
  }
  return null
}

export const startChessMatch = defineAction({
  name: 'startChessMatch', group: 'chess', risk: 'low', description: 'Open the chess screen and start a new match against Intelligence.',
  schema: z.object({ color: z.enum(['w', 'b', 'random']).default('w'), level: z.number().int().min(1).max(8).optional(), personality: z.string().optional(), idempotencyKey: z.string().optional() }),
  async run(p) {
    const level = p.level ?? useApp.getState().settings.defaultLevel
    const cfg: MatchCfg = { color: p.color, levelId: level, personality: p.personality ?? useApp.getState().settings.defaultPersonality, tcIndex: 0, rated: false }
    const g = await createMatch(cfg, humanName())
    const opened = await go(`/play?game=${g.id}`)
    const b = opened ? await waitForChess(7000, g.id) : null
    if (!b) return fail('I created the match but the chess screen did not open. Open Play vs AI to continue.', { data: { id: g.id } })
    const me = g.playerColor!
    return ok(`Chess is ready! You play ${sideName(me)}, I play ${sideName(me === 'w' ? 'b' : 'w')} at the ${levelById(level).name} level (Intelligence).${me === 'w' ? ' Your move!' : ' I\'ll open — one moment.'}`, { data: { id: g.id, color: me, level }, card: { kind: 'chess', title: `Chess vs Intelligence · ${levelById(level).name}`, lines: [`You: ${sideName(me)}`, me === 'w' ? 'Your move' : 'Intelligence is thinking'], link: `/play?game=${g.id}`, tone: 'ok' } })
  },
  verify: (_p, r) => getChessBridge()?.gameId === (r.data as { id: string })?.id,
})

export const setPlayerColor = defineAction({
  name: 'setPlayerColor', group: 'chess', risk: 'normal', description: 'Choose which colour you play. Starts a fresh match (the current one stays in your history).',
  schema: z.object({ color: z.enum(['w', 'b']) }),
  async run(p) {
    const s = await snapshot()
    const res = await startChessMatch.run({ color: p.color, level: s?.levelId ?? undefined })
    return res.ok ? ok(`Okay — you're now ${sideName(p.color)} and I'm ${sideName(p.color === 'w' ? 'b' : 'w')}. I started a fresh game (your previous one is saved in history).`, res) : res
  },
})

export const setChessDifficulty = defineAction({
  name: 'setChessDifficulty', group: 'chess', risk: 'normal', description: 'Change Intelligence’s strength (level 1–8) for the current match and/or your next ones.',
  schema: z.object({ level: z.number().int().min(1).max(8).optional(), delta: z.number().int().min(-7).max(7).optional(), scope: z.enum(['current', 'next', 'both']).default('both') }),
  async run(p) {
    const app = useApp.getState()
    const s = await snapshot()
    const base = (p.scope === 'next' ? app.settings.defaultLevel : s?.levelId ?? app.settings.defaultLevel)
    const target = Math.max(1, Math.min(8, p.level ?? base + (p.delta ?? 0)))
    let current = false
    if (p.scope !== 'next') {
      const b = getChessBridge()
      if (b?.isActive()) current = b.setAiLevel(target)
      else if (s) { const g = await getGame(s.id); if (g) { const key = g.playerColor === 'w' ? 'black' : 'white'; await putGame({ ...g, [key]: { ...g[key], levelId: target }, rated: false }); current = true } }
    }
    if (p.scope !== 'current') await app.patchSettings({ defaultLevel: target })
    const lv = levelById(target)
    return ok(`${p.delta && p.delta > 0 ? 'Challenge accepted! ' : ''}I'm now playing at level ${target} — ${lv.name}${current ? ' (from my next move)' : ''}.${p.scope === 'next' ? ' This applies to your next game.' : ''}`, { data: { level: target, current } })
  },
  verify: (_p, r) => { const lv = (r.data as { level: number }).level; return LEVELS.some((l) => l.id === lv) },
})

export const makeChessMove = defineAction({
  name: 'makeChessMove', group: 'chess', risk: 'low', description: 'Play a move for you on the live board (SAN like Nf3 or coordinates like e2e4). The engine replies.',
  schema: z.object({ move: z.string().min(2).max(12) }),
  async run(p) {
    const s = await snapshot()
    if (!s) return fail('There is no chess game in progress. Say “let’s play chess” to start one.')
    const b = s.live ? getChessBridge() : await ensureLive(s.id)
    if (!b) return fail('I could not reach the chess board. Open Play vs AI and try again.')
    const before = b.getSans().length
    const r = b.playMove(p.move)
    if (!r.ok) return fail(r.error)
    const reply = await aiReplied(b.gameId, before + 1 - 1 + 0)
    const over = !b.isActive()
    return ok(`You played ${r.san}.${reply ? ` I replied ${reply}.` : over ? ' That ends the game!' : ' I\'m thinking…'}`, { data: { played: r.san, reply, over }, card: { kind: 'chess', title: `You: ${r.san}${reply ? ` · Me: ${reply}` : ''}`, link: '/play', tone: 'ok' } })
  },
})

export const getChessPosition = defineAction({
  name: 'getChessPosition', group: 'chess', risk: 'low', description: 'Describe the current position (board, whose turn, last moves, material).',
  schema: z.object({}),
  async run() {
    const s = await snapshot()
    if (!s) return fail('There is no chess game in progress.')
    const c = new Chess(s.fen)
    let w = 0, bl = 0; const val: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }
    for (const row of c.board()) for (const x of row) if (x && x.type !== 'k') (x.color === 'w' ? (w += val[x.type]) : (bl += val[x.type]))
    const last = s.sans.slice(-4).join(' ')
    return ok(`It's ${sideName(c.turn())} to move (${s.sans.length} half-moves played). Material: White ${w}, Black ${bl}.${c.isCheck() ? ' Check!' : ''}${last ? ` Recent moves: ${last}.` : ''}`, { data: { fen: s.fen, turn: c.turn() }, card: { kind: 'chess', title: 'Current position', lines: asciiBoard(s.fen).split('\n').slice(0, 9), link: '/play' } })
  },
})

export const getChessLegalMoves = defineAction({
  name: 'getChessLegalMoves', group: 'chess', risk: 'low', description: 'List the legal moves in the current position (optionally for one square).',
  schema: z.object({ square: z.string().regex(/^[a-h][1-8]$/).optional() }),
  async run(p) {
    const s = await snapshot(); if (!s) return fail('There is no chess game in progress.')
    const moves = new Chess(s.fen).moves(p.square ? { square: p.square as never } : {})
    return ok(moves.length ? `${moves.length} legal move${moves.length === 1 ? '' : 's'}${p.square ? ` from ${p.square}` : ''}: ${moves.slice(0, 30).join(', ')}${moves.length > 30 ? '…' : ''}.` : 'There are no legal moves.', { data: { moves } })
  },
})

export const requestChessHint = defineAction({
  name: 'requestChessHint', group: 'chess', risk: 'low', description: 'Ask Intelligence for the best move (makes the game unrated).',
  schema: z.object({ reveal: z.boolean().default(false) }),
  async run(p) {
    const s = await snapshot(); if (!s) return fail('There is no chess game in progress.')
    if (s.playerColor && new Chess(s.fen).turn() !== s.playerColor) return fail('It is my turn, so there is nothing to hint yet.')
    const { getAnalysisEngine } = await import('@/engine/browser')
    const e = await getAnalysisEngine(); e.setOption('UCI_LimitStrength', false); e.setOption('Skill Level', 20)
    const res = await e.search(s.fen, { depth: 14, timeoutMs: 20000 })
    if (!res.bestmove) return fail('I could not find a good move right now.')
    const c = new Chess(s.fen); const mv = c.move({ from: res.bestmove.slice(0, 2), to: res.bestmove.slice(2, 4), promotion: res.bestmove[4] })
    getChessBridge()?.markCasual()
    return ok(p.reveal ? `Intelligence likes ${mv.san}.` : `Think about moving your ${PIECE_NAME[mv.piece]}. (Ask “show me the move” to reveal it.)`, { data: { san: mv.san, uci: res.bestmove, revealed: p.reveal } })
  },
})

export const undoChessMove = defineAction({
  name: 'undoChessMove', group: 'chess', risk: 'normal', description: 'Take back your last move (and my reply).',
  schema: z.object({}),
  async run() {
    const s = await snapshot(); if (!s) return fail('There is no chess game in progress.')
    const b = s.live ? getChessBridge() : await ensureLive(s.id)
    if (!b) return fail('I could not reach the chess board.')
    const before = b.getSans().length
    if (!b.undo()) return fail('There is nothing to undo.')
    await new Promise((r) => setTimeout(r, 200))
    return ok('Done — I took your last move back. The game is now unrated.', { data: { before, after: b.getSans().length } })
  },
  verify: (_p, r) => { const d = r.data as { before: number; after: number }; return d.after < d.before },
})

export const restartChessMatch = defineAction({
  name: 'restartChessMatch', group: 'chess', risk: 'normal', description: 'Start a new game with the same colour and level (the old one stays in history).',
  schema: z.object({}),
  async run() {
    const s = await snapshot()
    return startChessMatch.run({ color: s?.playerColor ?? 'w', level: s?.levelId ?? undefined })
  },
})

export const resignChessMatch = defineAction({
  name: 'resignChessMatch', group: 'chess', risk: 'high', description: 'Resign the current game (asks for confirmation; counts as a loss).',
  schema: z.object({}),
  confirmText: () => 'Resign this game? It will count as a loss.',
  async run() {
    const s = await snapshot(); if (!s || !s.active) return fail('There is no game in progress to resign.')
    const b = s.live ? getChessBridge() : await ensureLive(s.id)
    if (!b || !b.resign()) return fail('I could not resign the game.')
    await new Promise((r) => setTimeout(r, 300))
    return ok('You resigned. Good game! Want me to analyse it?', { data: { id: s.id } })
  },
  verify: () => { const b = getChessBridge(); return !b || !b.isActive() },
})

async function lastAiGame(): Promise<GameRecord | undefined> {
  const s = await snapshot(); if (s) { const g = await getGame(s.id); if (g) return g }
  return (await listGames()).find((g) => g.mode === 'ai')
}
export const analyseChessGame = defineAction({
  name: 'analyseChessGame', group: 'chess', risk: 'low', description: 'Open the full engine analysis of the current or last chess game.',
  schema: z.object({ gameId: z.string().optional() }),
  async run(p) {
    const g = p.gameId ? await getGame(p.gameId) : await lastAiGame()
    if (!g || g.sans.length === 0) return fail('There is no chess game with moves to analyse yet.')
    const opened = await go(`/analysis/${g.id}?run=1`)
    return opened ? ok('Opening the analysis — Intelligence is checking every move now.', { data: { id: g.id }, card: { kind: 'chess', title: 'Game analysis', lines: [`${Math.ceil(g.sans.length / 2)} moves`], link: `/analysis/${g.id}` } }) : fail('I could not open the analysis page.')
  },
})

export const explainLastChessMove = defineAction({
  name: 'explainLastChessMove', group: 'chess', risk: 'low', description: 'Explain why the engine played its last move (using a real Intelligence evaluation).',
  schema: z.object({}),
  async run() {
    const s = await snapshot(); if (!s || s.sans.length === 0) return fail('No moves have been played yet.')
    const g = await getGame(s.id); const sans = s.sans
    const aiColor = s.playerColor === 'w' ? 'b' : 'w'
    let idx = sans.length - 1
    const r = replay(g?.startFen ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', sans)
    while (idx >= 0 && r.moves[idx].color !== aiColor) idx--
    if (idx < 0) return fail('I have not moved yet.')
    const { getAnalysisEngine } = await import('@/engine/browser')
    const { analyzeGame } = await import('@/lib/analysis'); const { explainMove } = await import('@/lib/coach')
    const a = await analyzeGame(await getAnalysisEngine(), [sans[idx]], { startFen: r.fens[idx], depth: 12 })
    const x = explainMove(a.moves[0], 'beginner')
    return ok(`I played ${sans[idx]}. ${x.paragraphs.join(' ')}`, { data: { san: sans[idx] } })
  },
})

export const getLastChessResult = defineAction({
  name: 'getLastChessResult', group: 'chess', risk: 'low', description: 'The result of the most recently finished chess game vs the AI (from stored data).',
  schema: z.object({}),
  async run() {
    const g = (await listGames()).find((x) => x.mode === 'ai' && x.status === 'finished' && x.reason !== 'resignation' || x.mode === 'ai' && x.status === 'finished')
    if (!g) return fail('No finished chess game found yet.')
    const mine = g.playerColor === 'w' ? '1-0' : '0-1'
    const result = g.result === '1/2-1/2' ? 'draw' : g.result === mine ? 'win' : 'loss'
    return ok(`Your last game was a ${result}: ${reasonText(g.reason, g.result)} after ${Math.ceil(g.sans.length / 2)} moves.`, { data: { id: g.id, result, moves: g.sans.length, reason: g.reason, opponent: (g.playerColor === 'w' ? g.black : g.white).name } })
  },
})

export const CHESS_ACTIONS = [startChessMatch, setPlayerColor, setChessDifficulty, makeChessMove, getChessPosition, getChessLegalMoves, requestChessHint, undoChessMove, restartChessMatch, resignChessMatch, analyseChessGame, explainLastChessMove, getLastChessResult]
