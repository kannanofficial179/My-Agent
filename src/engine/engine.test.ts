// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { Chess } from 'chess.js'
import { createNodeEngine } from '@/test/nodeEngine'
import type { UciEngine } from './uci'
import { chooseAiMove } from './ai'
import { LEVELS, PERSONALITIES } from './difficulty'
import { analyzeGame } from '@/lib/analysis'

let engine: UciEngine
beforeAll(async () => { engine = await createNodeEngine() }, 60000)
afterAll(() => engine.terminate())

describe('real Stockfish (offline WASM)', () => {
  it('finds mate in one (back-rank)', async () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'
    const r = await engine.search(fen, { depth: 8 })
    expect(r.bestmove).toBe('a1a8')
    expect(r.lines[0].mate).toBe(1)
  })

  it('every difficulty level returns a legal move', async () => {
    for (const level of LEVELS) {
      const r = await chooseAiMove(engine, { fen: new Chess().fen(), level, personality: 'coach', movetime: 80 })
      const c = new Chess()
      expect(() => c.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] })).not.toThrow()
    }
  }, 60000)

  it('every personality returns a legal move in a tactical position', async () => {
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'
    for (const p of PERSONALITIES) {
      const r = await chooseAiMove(engine, { fen, level: LEVELS[4], personality: p.id, movetime: 150 })
      expect(new Chess(fen).moves()).toContain(r.san)
    }
  }, 60000)

  it('handles search timeouts by rejecting, then recovers', async () => {
    await expect(engine.search(new Chess().fen(), { depth: 40, timeoutMs: 150 })).rejects.toThrow(/in time/)
    const r = await engine.search(new Chess().fen(), { depth: 6 })
    expect(r.bestmove).toBeTruthy()
  }, 30000)

  it('analyses a game and flags a blunder', async () => {
    // 1.f3 e5 2.g4?? Qh4#  (fool's mate)
    const a = await analyzeGame(engine, ['f3', 'e5', 'g4', 'Qh4#'], { depth: 8 })
    expect(a.moves).toHaveLength(4)
    expect(a.moves[2].quality).toBe('blunder')
    expect(a.evals[4]).toBe(-10000)
    expect(a.black.accuracy).toBeGreaterThan(a.white.accuracy!)
  }, 60000)
})
