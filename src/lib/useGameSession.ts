import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MoveInput } from '@/components/Board'
import { putGame, bumpDaily } from '@/db/db'
import type { GameRecord } from '@/db/types'
import { getAnalysisEngine, getPlayEngine, resetEngine } from '@/engine/browser'
import { chooseAiMove } from '@/engine/ai'
import { levelById } from '@/engine/difficulty'
import { lineToWhiteCp } from '@/engine/uci'
import { gameStatus, uciOf, type EndReason, type Result } from './chessUtils'
import { buildPgn, replay, timeoutResult } from './game'
import { eloUpdate, XP } from './progress'
import { soundForMove, sfx } from './sound'
import { useApp } from '@/store/app'
import { Chess as ChessJs } from 'chess.js'
import { registerChess } from '@/agent/bridges'
import { bus } from '@/agent/bus'

export interface Hint { uci: string; san: string; stage: 1 | 2 }

export function useGameSession(initial: GameRecord) {
  const settings = useApp((s) => s.settings)
  const profile = useApp((s) => s.profile)
  const [game, setGame] = useState<GameRecord>(initial)
  const gameRef = useRef(game)
  gameRef.current = game
  const [paused, setPaused] = useState(false)
  const [thinking, setThinking] = useState<{ depth?: number; cp?: number } | null>(null)
  const [now, setNow] = useState(Date.now())
  const [viewPly, setViewPly] = useState<number | null>(null)
  const [hint, setHint] = useState<Hint | null>(null)
  const [hintBusy, setHintBusy] = useState(false)
  const [drawNotice, setDrawNotice] = useState<string | null>(null)
  const [showResult, setShowResult] = useState(false)
  const turnStart = useRef(Date.now())
  const lastTick = useRef(Date.now())
  const aiToken = useRef(0)
  const finishedRef = useRef(initial.status === 'finished')
  const playMs = useRef(initial.durationMs)

  const rep = useMemo(() => replay(game.startFen, game.sans), [game.startFen, game.sans])
  const turn = rep.chess.turn()
  const aiColor = game.mode === 'ai' && game.playerColor ? (game.playerColor === 'w' ? 'b' : 'w') : null
  const active = game.status === 'active'
  const level = aiColor ? levelById((aiColor === 'w' ? game.white : game.black).levelId ?? 3) : null
  const personality = (aiColor === 'w' ? game.white : game.black).personality ?? 'coach'

  // ---------- clocks ----------
  const tc = game.timeControl && game.timeControl.baseMs > 0 ? game.timeControl : null
  const running = active && !paused && !!tc
  const elapsed = running ? now - turnStart.current : 0
  const clockMs = useMemo(() => {
    if (!tc || !game.clocks) return null
    return { w: game.clocks.w - (running && turn === 'w' ? elapsed : 0), b: game.clocks.b - (running && turn === 'b' ? elapsed : 0) }
  }, [tc, game.clocks, running, turn, elapsed])

  const persist = useCallback(async (g: GameRecord) => {
    if (useApp.getState().settings.autoSave || g.status === 'finished') {
      try { await putGame(g) } catch (e) { useApp.getState().notify({ title: 'Could not save game', body: String(e), kind: 'warn' }) }
    }
  }, [])

  // ---------- finishing ----------
  const finish = useCallback(async (base: GameRecord, result: Result, reason: EndReason) => {
    if (finishedRef.current) return
    finishedRef.current = true
    aiToken.current++
    const app = useApp.getState()
    let ratingDelta: number | undefined
    const p = app.profile
    const aiLevelId = base.mode === 'ai' ? (base.playerColor === 'w' ? base.black.levelId : base.white.levelId) : undefined
    if (base.rated && base.mode === 'ai' && p && aiLevelId && result !== '*') {
      const score = result === '1/2-1/2' ? 0.5 : (result === '1-0') === (base.playerColor === 'w') ? 1 : 0
      const next = eloUpdate(p.rating, levelById(aiLevelId).nominal, score, p.rating < 1200 ? 40 : 28)
      ratingDelta = next - p.rating
      await app.patchProfile({ rating: next })
    }
    const done: GameRecord = {
      ...base, status: 'finished', result, reason, updatedAt: Date.now(), ratingDelta,
      pgn: buildPgn({ ...base, result }, base.mode === 'ai' ? { Annotator: 'Hobbay' } : {}),
    }
    setGame(done)
    await persist(done)
    setShowResult(true)
    if (base.mode === 'ai') { const mine = base.playerColor === 'w' ? '1-0' : '0-1'; bus.emit('chess.finished', { gameId: base.id, result: result === '1/2-1/2' ? 'draw' : result === mine ? 'win' : 'loss', reason: String(reason), moves: base.sans.length, opponent: (base.playerColor === 'w' ? base.black : base.white).name }) }
    const humanWon = base.mode === 'ai' && ((result === '1-0') === (base.playerColor === 'w')) && result !== '1/2-1/2'
    sfx[humanWon ? 'win' : 'end']()
    await bumpDaily({ games: 1, practiceMs: playMs.current })
    await app.award(XP.gameFinished + (humanWon ? XP.win : result === '1/2-1/2' ? XP.draw : 0), 'Game completed', 0)
  }, [persist])

  // ---------- applying moves ----------
  const applyMove = useCallback((inp: MoveInput | { uci: string }, source: 'human' | 'ai'): boolean => {
    const g = gameRef.current
    if (g.status !== 'active') return false
    const r = replay(g.startFen, g.sans)
    let mv
    try {
      const m = 'uci' in inp
        ? { from: inp.uci.slice(0, 2), to: inp.uci.slice(2, 4), promotion: inp.uci[4] }
        : inp
      mv = r.chess.move(m)
    } catch { return false }
    const t = Date.now()
    let clocks = g.clocks
    if (g.timeControl && g.timeControl.baseMs > 0 && clocks) {
      const spent = t - turnStart.current
      clocks = { ...clocks, [mv.color]: Math.max(0, clocks[mv.color] - spent) + g.timeControl.incMs }
    }
    turnStart.current = t
    const sans = [...g.sans, mv.san]
    const st = gameStatus(r.chess)
    const next: GameRecord = { ...g, sans, fen: r.chess.fen(), clocks, updatedAt: t, durationMs: playMs.current }
    setGame(next)
    if (source === 'human') setViewPly(null)   // the AI replying must not pull the player out of reviewing earlier moves
    setHint(null)
    setDrawNotice(null)
    if (useApp.getState().settings.sound) soundForMove(mv)
    if (st.over) void finish(next, st.result, st.reason)
    else void persist(next)
    return true
  }, [finish, persist])

  const onUserMove = useCallback((m: MoveInput) => {
    if (!active || paused || viewPly !== null) return
    applyMove(m, 'human')
  }, [active, paused, viewPly, applyMove])

  // ---------- tick: clock, flag-fall, play time ----------
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => {
      const t = Date.now()
      if (!paused) playMs.current += Math.min(1000, t - lastTick.current)
      lastTick.current = t
      setNow(t)
      const g = gameRef.current
      if (!paused && g.timeControl && g.timeControl.baseMs > 0 && g.clocks) {
        const r = replay(g.startFen, g.sans)
        const side = r.chess.turn()
        if (g.clocks[side] - (t - turnStart.current) <= 0) {
          const res = timeoutResult(r.chess, side)
          void finish({ ...g, clocks: { ...g.clocks, [side]: 0 } }, res.result, res.reason)
        }
      }
    }, 100)
    return () => clearInterval(id)
  }, [active, paused, finish])

  // ---------- AI turn ----------
  const plyCount = game.sans.length
  useEffect(() => {
    if (!active || paused || !aiColor || !level || turn !== aiColor) return
    const token = ++aiToken.current
    const startedAt = Date.now()
    let cancelled = false
    ;(async () => {
      setThinking({})
      const fen = gameRef.current.fen
      const rated = gameRef.current.rated
      let uci: string | null = null
      try {
        const engine = await getPlayEngine()
        const res = await chooseAiMove(engine, {
          fen, level, personality: personality as never,
          onInfo: rated ? undefined : (lines) => { const l = lines[0]; if (l && !cancelled) setThinking({ depth: l.depth, cp: lineToWhiteCp(l, fen.split(' ')[1] === 'w') }) },
        })
        uci = res.uci
      } catch {
        await resetEngine('play')
        useApp.getState().notify({ title: 'Engine hiccup', body: 'The engine timed out; a safe fallback move was played.', kind: 'warn' })
        const r = replay(gameRef.current.startFen, gameRef.current.sans)
        const legal = r.chess.moves({ verbose: true })
        if (legal.length) uci = uciOf(legal[Math.floor(Math.random() * legal.length)])
      }
      const wait = Math.max(0, 400 - (Date.now() - startedAt))
      if (wait) await new Promise((r) => setTimeout(r, wait))
      if (cancelled || token !== aiToken.current || gameRef.current.sans.length !== plyCount) return
      setThinking(null)
      if (uci) applyMove({ uci }, 'ai')
    })()
    return () => { cancelled = true }
  }, [active, paused, aiColor, level, turn, plyCount, personality, applyMove])

  // ---------- actions ----------
  const resign = useCallback((side?: 'w' | 'b') => {
    const g = gameRef.current
    if (g.status !== 'active') return
    const loser = side ?? (g.mode === 'ai' ? g.playerColor! : replay(g.startFen, g.sans).chess.turn())
    void finish(g, loser === 'w' ? '0-1' : '1-0', 'resignation')
  }, [finish])

  const agreeDraw = useCallback(() => { const g = gameRef.current; if (g.status === 'active') void finish(g, '1/2-1/2', 'agreement') }, [finish])

  /** Offer a draw to the AI: it accepts only when the engine judges its own position as equal or worse. */
  const offerDrawToAi = useCallback(async () => {
    const g = gameRef.current
    if (g.mode !== 'ai' || g.status !== 'active' || g.sans.length < 10) { setDrawNotice('The AI declines: too early in the game.'); return }
    setDrawNotice('The AI is considering your offer…')
    try {
      const e = await getAnalysisEngine()
      const res = await e.search(g.fen, { depth: 12, timeoutMs: 15000 })
      const l = res.lines[0]
      const white = g.fen.split(' ')[1] === 'w'
      const cp = l ? lineToWhiteCp(l, white) : 0
      const aiIsWhite = g.playerColor === 'b'
      const aiEval = aiIsWhite ? cp : -cp
      if (aiEval <= 25) { setDrawNotice(null); agreeDraw() } else setDrawNotice('The AI declines the draw — it likes its position.')
    } catch { setDrawNotice('The AI could not evaluate the offer.') }
  }, [agreeDraw])

  const undo = useCallback(() => {
    const g = gameRef.current
    if (g.status !== 'active' || !g.sans.length) return
    aiToken.current++
    setThinking(null)
    const r = replay(g.startFen, g.sans)
    let remove = 1
    if (g.mode === 'ai' && g.playerColor) remove = r.chess.turn() === g.playerColor ? 2 : 1
    remove = Math.min(remove, g.sans.length)
    const sans = g.sans.slice(0, g.sans.length - remove)
    const back = replay(g.startFen, sans)
    turnStart.current = Date.now()
    const next = { ...g, sans, fen: back.chess.fen(), rated: false, updatedAt: Date.now() }
    setGame(next); setViewPly(null); setHint(null)
    void persist(next)
  }, [persist])

  const togglePause = useCallback(() => {
    const g = gameRef.current
    if (g.status !== 'active') return
    if (!paused) {
      aiToken.current++
      setThinking(null)
      void getPlayEngine().then((e) => e.stop()).catch(() => undefined)
      // bank the running clock so time does not drain while paused
      if (g.timeControl && g.timeControl.baseMs > 0 && g.clocks) {
        const side = replay(g.startFen, g.sans).chess.turn()
        setGame({ ...g, clocks: { ...g.clocks, [side]: g.clocks[side] - (Date.now() - turnStart.current) } })
      }
      setPaused(true)
    } else {
      turnStart.current = Date.now()
      lastTick.current = Date.now()
      setPaused(false)
    }
  }, [paused])

  const requestHint = useCallback(async () => {
    const g = gameRef.current
    if (g.status !== 'active') return
    if (hint && hint.stage === 1) { setHint({ ...hint, stage: 2 }); return }
    setHintBusy(true)
    try {
      const e = await getAnalysisEngine()
      e.setOption('UCI_LimitStrength', false); e.setOption('Skill Level', 20)
      const res = await e.search(g.fen, { depth: 14, timeoutMs: 20000 })
      if (res.bestmove) {
        const r = replay(g.startFen, g.sans)
        const mv = r.chess.move({ from: res.bestmove.slice(0, 2), to: res.bestmove.slice(2, 4), promotion: res.bestmove[4] })
        setHint({ uci: res.bestmove, san: mv.san, stage: 1 })
        setGame((cur) => ({ ...cur, rated: false }))
      }
    } catch { useApp.getState().notify({ title: 'Hint unavailable', body: 'The engine did not respond.', kind: 'warn' }) }
    setHintBusy(false)
  }, [hint])

  // ---- bridge: lets the assistant act on THIS live game (same state, same engine, same rules) ----
  const api = useRef<{ undo: () => void; resign: () => void; apply: (m: { from: string; to: string; promotion?: string }) => boolean; pause: () => void }>({ undo, resign: () => resign(), apply: () => false, pause: togglePause })
  api.current = { undo, resign: () => resign(), apply: (m) => applyMove(m as never, 'human'), pause: togglePause }
  const thinkingRef = useRef(false); thinkingRef.current = !!thinking
  useEffect(() => registerChess({
    gameId: initial.id,
    getFen: () => gameRef.current.fen,
    getSans: () => gameRef.current.sans,
    getTurn: () => replay(gameRef.current.startFen, gameRef.current.sans).chess.turn(),
    getPlayerColor: () => gameRef.current.playerColor,
    isActive: () => gameRef.current.status === 'active',
    isThinking: () => thinkingRef.current,
    playMove: (input) => {
      const g = gameRef.current
      if (g.status !== 'active') return { ok: false, error: 'This game is already over.' }
      const r = replay(g.startFen, g.sans)
      if (g.mode === 'ai' && g.playerColor && r.chess.turn() !== g.playerColor) return { ok: false, error: 'It is my turn right now — give me a moment.' }
      const probe = new ChessJs(r.chess.fen())
      let mv
      try { mv = /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(input) ? probe.move({ from: input.slice(0, 2).toLowerCase(), to: input.slice(2, 4).toLowerCase(), promotion: input[4]?.toLowerCase() }) : probe.move(input) } catch { mv = null }
      if (!mv) return { ok: false, error: `"${input}" is not a legal move in this position.` }
      return api.current.apply({ from: mv.from, to: mv.to, promotion: mv.promotion }) ? { ok: true, san: mv.san } : { ok: false, error: 'The move could not be played.' }
    },
    undo: () => { if (gameRef.current.status !== 'active' || !gameRef.current.sans.length) return false; api.current.undo(); return true },
    resign: () => { if (gameRef.current.status !== 'active') return false; api.current.resign(); return true },
    setAiLevel: (id) => {
      const g = gameRef.current; if (g.mode !== 'ai' || g.status !== 'active') return false
      const key = g.playerColor === 'w' ? 'black' : 'white'
      setGame({ ...g, [key]: { ...g[key], levelId: id }, rated: false, updatedAt: Date.now() }); return true
    },
    getAiLevel: () => { const g = gameRef.current; return g.mode === 'ai' ? (g.playerColor === 'w' ? g.black : g.white).levelId ?? null : null },
    markCasual: () => setGame((cur) => ({ ...cur, rated: false })),
    togglePause: () => api.current.pause(),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [initial.id])

  const viewFen = viewPly === null ? game.fen : rep.fens[Math.min(viewPly, rep.fens.length - 1)]
  const viewMove = (() => {
    const idx = (viewPly === null ? game.sans.length : viewPly) - 1
    const m = rep.moves[idx]
    return m ? { from: m.from, to: m.to } : null
  })()

  return {
    game, rep, turn, active, paused, thinking, clockMs, viewPly, setViewPly, viewFen, viewMove,
    hint, hintBusy, drawNotice, showResult, setShowResult, aiColor, level, profile, settings,
    onUserMove, resign, agreeDraw, offerDrawToAi, undo, togglePause, requestHint, setDrawNotice, setGame,
  }
}
