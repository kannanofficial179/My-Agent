import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Chess, type Square } from 'chess.js'
import { createNodeEngine } from '@/test/nodeEngine'
import type { UciEngine } from '@/engine/uci'
import { START_FEN } from '@/lib/chessUtils'
import type { GameRecord } from '@/db/types'
import { replay } from '@/lib/game'
import { Stopped } from './driver'
import { capturedPieces, explainMove, playChess, type Deps, type Hands, type Searcher, type Side } from './chess'
import { useControl } from './store'
import type { Ctx } from './types'
import { buildStyle, choose, featuresOf } from '@/adaptive/chessStyle'

let bobo: UciEngine, opp: UciEngine
beforeAll(async () => { [bobo, opp] = await Promise.all([createNodeEngine(), createNodeEngine()]) }, 60000)
afterAll(() => { bobo?.terminate(); opp?.terminate() })

/** A stand-in for the saved game + the app's own AI opponent. Moves only count if they are legal, exactly like the real board. */
class Sim {
  game: GameRecord; log: string[] = []; oppThinking = false; reject = 0; moveCalls = 0
  constructor(public botSide: Side, startFen = START_FEN, public oppDepth = 1, public opponentDelay = 5) {
    const human = { name: 'You', kind: 'human' as const }, ai = { name: 'Stockfish · Test', kind: 'ai' as const, levelId: 1, personality: 'coach' }
    this.game = { id: 'g1', createdAt: Date.now(), updatedAt: Date.now(), mode: 'ai', status: 'active', white: botSide === 'w' ? human : ai, black: botSide === 'w' ? ai : human, playerColor: botSide, startFen, fen: startFen, sans: [], pgn: '', result: '*', reason: null, rated: false, timeControl: null, clocks: null, durationMs: 0 } as GameRecord
    this.kick()
  }
  private chess() { return replay(this.game.startFen, this.game.sans).chess }
  private finishIfOver() {
    const c = this.chess(); if (!c.isGameOver()) return false
    this.game = { ...this.game, status: 'finished', result: c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2', reason: c.isCheckmate() ? 'checkmate' : c.isStalemate() ? 'stalemate' : 'draw' } as GameRecord
    return true
  }
  /** the app's AI answers when it is its turn */
  kick() {
    if (this.game.status !== 'active' || this.oppThinking) return
    const c = this.chess(); if (c.turn() === this.botSide) return
    this.oppThinking = true
    setTimeout(async () => {
      try {
        if (this.game.status !== 'active') return
        const cur = this.chess(); if (cur.turn() === this.botSide) return
        const r = await opp.search(cur.fen(), { depth: this.oppDepth, movetime: 30 })
        const m = cur.move({ from: r.bestmove!.slice(0, 2) as Square, to: r.bestmove!.slice(2, 4) as Square, promotion: r.bestmove![4] })
        this.game = { ...this.game, sans: [...this.game.sans, m.san], fen: cur.fen() } as GameRecord
        this.finishIfOver()
      } finally { this.oppThinking = false }
    }, this.opponentDelay)
  }
  hands: Hands = {
    startGame: async () => this.game, continueGame: async () => this.game,
    read: async () => structuredClone(this.game),
    move: async (_ctx, from, to, promotion) => {
      this.moveCalls++
      if (this.reject > 0) { this.reject--; return }      // the board ignored the click
      const c = this.chess(); if (c.turn() !== this.botSide || this.game.status !== 'active') return
      let m; try { m = c.move({ from: from as Square, to: to as Square, promotion }) } catch { return }   // illegal: board refuses
      this.log.push(`${from}${to}${promotion ?? ''}`)
      this.game = { ...this.game, sans: [...this.game.sans, m.san], fen: c.fen() } as GameRecord
      if (!this.finishIfOver()) this.kick()
    },
  }
}
const mkCtx = (ac = new AbortController()): Ctx => ({ signal: ac.signal, speed: 'fast', border: () => undefined, activity: () => undefined, plan: { id: 'p', goal: 'g', steps: [], createdAt: Date.now(), outcome: 'running' } })
const job = (side: Side, o: object = {}) => ({ side, levelId: 1, depth: 6, moveMs: 80, explain: true, fresh: true, ...o })
const deps = (sim: Sim, extra: Partial<Deps> = {}): Deps => ({ engine: async () => bobo as Searcher, hands: sim.hands, opponentWaitMs: 8000, ...extra })

describe('autonomous chess player (real Stockfish)', () => {
  it('plays a whole game as White against the app AI and ends in a result', async () => {
    const sim = new Sim('w')
    const out = await playChess(mkCtx(), job('w'), deps(sim))
    expect(sim.game.status).toBe('finished')
    expect(out).toMatch(/Bobo won|Draw|Bobo lost/)
    expect(sim.game.sans.length).toBeGreaterThan(8)
    // every move Bobo made went through the board hands and is in the saved game exactly once
    const bySide = sim.game.sans.filter((_, i) => i % 2 === 0).length
    expect(sim.log.length).toBe(bySide)
    expect(replay(sim.game.startFen, sim.game.sans).ok).toBe(true)
    expect(useControl.getState().chess?.status).toBe('finished')
  }, 120000)

  it('plays as Black (opponent moves first) and wins against a beginner by checkmate', async () => {
    const sim = new Sim('b')
    const out = await playChess(mkCtx(), job('b', { depth: 8 }), deps(sim))
    expect(sim.game.status).toBe('finished')
    expect(out).toMatch(/Bobo won/)
    expect(sim.game.result).toBe('0-1'); expect(sim.game.reason).toBe('checkmate')
    expect(sim.game.sans[0]).toBeTruthy(); expect(sim.log.length).toBe(Math.floor(sim.game.sans.length / 2))
  }, 120000)

  it('delivers checkmate in one when it is there', async () => {
    const sim = new Sim('w', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1')    // Ra8#
    const out = await playChess(mkCtx(), job('w'), deps(sim))
    expect(sim.game.sans).toEqual(['Ra8#']); expect(out).toMatch(/Bobo won/)
    expect(useControl.getState().chess?.explanation).toMatch(/checkmate/)
  }, 30000)

  it('promotes: passes the promotion piece to the board and the saved game shows it', async () => {
    const sim = new Sim('w', '8/P6k/8/8/8/8/8/K7 w - - 0 1')
    const seen: string[] = []; const h = sim.hands.move; sim.hands.move = async (c, f, t, p) => { seen.push(`${f}${t}${p ?? ''}`); return h(c, f, t, p) }
    const eng: Searcher = { search: async () => ({ bestmove: 'a7a8q', lines: [{ multipv: 1, depth: 6, cp: 900, pv: ['a7a8q'] }] }), setOption: () => undefined }
    const ac = new AbortController()
    const p = playChess(mkCtx(ac), job('w'), deps(sim, { engine: async () => eng })).catch(() => undefined); await new Promise((r) => setTimeout(r, 400)); ac.abort(); await p
    expect(seen[0]).toBe('a7a8q'); expect(sim.game.sans[0]).toBe('a8=Q')
  }, 30000)

  it('plays castling and en passant when they are the best move', async () => {
    const castle = new Sim('w', 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 1)
    const eng: Searcher = { search: async () => ({ bestmove: 'e1g1', lines: [{ multipv: 1, depth: 6, cp: 20, pv: ['e1g1'] }] }), setOption: () => undefined }
    const ac = new AbortController()
    const p1 = playChess(mkCtx(ac), job('w'), deps(castle, { engine: async () => eng })).catch(() => undefined); await new Promise((r) => setTimeout(r, 400)); ac.abort(); await p1
    expect(castle.game.sans[0]).toBe('O-O')
    const ep = new Sim('w', '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 1)
    const eng2: Searcher = { search: async () => ({ bestmove: 'e5d6', lines: [{ multipv: 1, depth: 6, cp: 120, pv: ['e5d6'] }] }), setOption: () => undefined }
    const ac2 = new AbortController()
    const p2 = playChess(mkCtx(ac2), job('w'), deps(ep, { engine: async () => eng2 })).catch(() => undefined); await new Promise((r) => setTimeout(r, 400)); ac2.abort(); await p2
    expect(ep.game.sans[0]).toBe('exd6')
    expect(explainMove('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6', 120, undefined, 6)).toMatch(/captures a pawn/)
  }, 30000)

  it('recognises stalemate as a draw', async () => {
    const sim = new Sim('w', '7k/5K2/8/6Q1/8/8/8/8 w - - 0 1')
    const eng: Searcher = { search: async () => ({ bestmove: 'g5g6', lines: [{ multipv: 1, depth: 6, cp: 0, pv: ['g5g6'] }] }), setOption: () => undefined }   // Qg6 is stalemate
    const out = await playChess(mkCtx(), job('w'), deps(sim, { engine: async () => eng }))
    expect(sim.game.sans).toEqual(['Qg6']); expect(out).toMatch(/Draw/); expect(sim.game.reason).toBe('stalemate')
  }, 20000)

  it('rejects an illegal move from the engine and plays nothing', async () => {
    const sim = new Sim('w')
    const eng: Searcher = { search: async () => ({ bestmove: 'e2e5', lines: [] }), setOption: () => undefined }
    await expect(playChess(mkCtx(), job('w'), deps(sim, { engine: async () => eng }))).rejects.toThrow(/not legal/)
    expect(sim.game.sans).toEqual([]); expect(sim.moveCalls).toBe(0)
  })

  it('retries once when the board ignored the click, never twice for one move', async () => {
    const sim = new Sim('w', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'); sim.reject = 1
    await playChess(mkCtx(), job('w'), deps(sim))
    expect(sim.moveCalls).toBe(2); expect(sim.game.sans).toEqual(['Ra8#'])
    const stuck = new Sim('w', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'); stuck.reject = 99
    await expect(playChess(mkCtx(), job('w'), deps(stuck))).rejects.toThrow(/did not accept/)
    expect(stuck.moveCalls).toBe(2); expect(stuck.game.sans).toEqual([])
  }, 40000)

  it('pauses and resumes without moving while paused', async () => {
    const sim = new Sim('w'); let paused = true
    const p = playChess(mkCtx(), job('w'), deps(sim, { isPaused: () => paused }))
    await new Promise((r) => setTimeout(r, 400))
    expect(sim.game.sans).toEqual([]); expect(useControl.getState().chess?.status).toBe('paused')
    paused = false
    await new Promise((r) => setTimeout(r, 1200)); expect(sim.game.sans.length).toBeGreaterThan(0)
    const ac = new AbortController(); void ac
    paused = true; await new Promise((r) => setTimeout(r, 300))
    const n = sim.game.sans.length; await new Promise((r) => setTimeout(r, 700)); expect(sim.game.sans.length).toBe(n)
    sim.game = { ...sim.game, status: 'finished', result: '1/2-1/2', reason: 'agreement' } as GameRecord; paused = false
    await p
  }, 40000)

  it('stops during calculation and during the opponent turn, and never plays a move after', async () => {
    const sim = new Sim('w')
    const slow: Searcher & { stop: () => void } = { search: () => new Promise((r) => setTimeout(() => r({ bestmove: 'e2e4', lines: [] }), 600)), setOption: () => undefined, stop: () => undefined }
    const ac = new AbortController(); const p = playChess(mkCtx(ac), job('w'), deps(sim, { engine: async () => slow as unknown as Searcher }))
    await new Promise((r) => setTimeout(r, 150)); ac.abort()
    await expect(p).rejects.toBeInstanceOf(Stopped); await new Promise((r) => setTimeout(r, 800)); expect(sim.game.sans).toEqual([])

    const sim2 = new Sim('b', START_FEN, 1, 3000)   // opponent (White) is "thinking"
    const ac2 = new AbortController(); const p2 = playChess(mkCtx(ac2), job('b'), deps(sim2))
    await new Promise((r) => setTimeout(r, 300)); expect(useControl.getState().chess?.status).toBe('waiting'); ac2.abort()
    await expect(p2).rejects.toBeInstanceOf(Stopped); expect(sim2.moveCalls).toBe(0)
  }, 20000)

  it('after a refresh it continues from the saved game, with the real position, without repeating a move', async () => {
    const sim = new Sim('w')
    const ac = new AbortController(); const p1 = playChess(mkCtx(ac), job('w'), deps(sim))
    await new Promise((r) => setTimeout(r, 1500)); ac.abort(); await p1.catch(() => undefined)
    await new Promise((r) => setTimeout(r, 300))
    const before = sim.game.sans.length; expect(before).toBeGreaterThan(1)
    const p2 = playChess(mkCtx(), job('w', { fresh: false }), deps(sim))
    await new Promise((r) => setTimeout(r, 2500))
    expect(sim.game.sans.length).toBeGreaterThan(before)
    expect(replay(sim.game.startFen, sim.game.sans).ok).toBe(true)
    const moves = sim.game.sans.filter((_, i) => i % 2 === 0); expect(sim.log.length).toBe(moves.length)   // no duplicate moves
    sim.game = { ...sim.game, status: 'finished', result: '1/2-1/2', reason: 'agreement' } as GameRecord
    await p2
  }, 40000)

  it('reports an engine that fails to load, and plays nothing', async () => {
    const sim = new Sim('w')
    await expect(playChess(mkCtx(), job('w'), deps(sim, { engine: async () => { throw new Error('worker 404') } }))).rejects.toThrow(/engine could not be loaded/)
    expect(useControl.getState().chess?.status).toBe('error'); expect(sim.moveCalls).toBe(0)
  })

  it('tracks captured pieces from the real position', () => {
    const c = new Chess(); for (const m of ['e4', 'd5', 'exd5', 'Qxd5']) c.move(m)
    expect(capturedPieces(c.fen(), 'w')).toEqual({ byBobo: ['p'], byOpponent: ['p'] })
  })
})

// last, because the opponent's engine is shared and remembers earlier games
describe('play like me (real Stockfish)', () => {
  it('plays like the person: their own opening, explained as learned, in a legal finished game', async () => {
    const own = await createNodeEngine()      // its own engine: a shared one would carry this game's memory into the next test
    const sim = new Sim('w'), first: string[] = [], sans = 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6'.split(' ')
    const review = { kind: 'game' as const, id: 'game:x', gameId: 'x', at: 1, session: 's', features: featuresOf(sans, 'w', START_FEN), mistakes: [], phases: {}, missedWins: 0, result: 'win' as const }
    const style = buildStyle([review], [{ id: 'x', sans, startFen: START_FEN, playerColor: 'w' } as unknown as GameRecord])
    const out = await playChess(mkCtx(), job('w', { style: { pick: (fen: string, lines: never[]) => { const c = choose(fen, lines, style, 12); if (c) first.push(c.why); return c } } }), deps(sim, { engine: async () => own as Searcher })); own.terminate()
    expect(sim.game.sans[0]).toBe('d4'); expect(first[0]).toContain('You have played d4'); expect(sim.game.status).toBe('finished'); expect(replay(START_FEN, sim.game.sans).ok).toBe(true); expect(out).toMatch(/Bobo won|Draw|Bobo lost/)
  }, 120000)
})
