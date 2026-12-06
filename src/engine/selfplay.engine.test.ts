// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { Chess } from 'chess.js'
import { createNodeEngine } from '@/test/nodeEngine'
import type { UciEngine } from './uci'
import { chooseAiMove } from './ai'
import { LEVELS, PERSONALITIES, type PersonalityId } from './difficulty'
import { gameStatus } from '@/lib/chessUtils'

let engine: UciEngine
beforeAll(async () => { engine = await createNodeEngine() }, 60000)
afterAll(() => engine.terminate())

async function selfPlay(levelW: number, levelB: number, pw: PersonalityId, pb: PersonalityId, maxPlies: number) {
  const c = new Chess()
  let plies = 0
  while (!gameStatus(c).over && plies < maxPlies) {
    const white = c.turn() === 'w'
    const r = await chooseAiMove(engine, { fen: c.fen(), level: LEVELS[(white ? levelW : levelB) - 1], personality: white ? pw : pb, movetime: 25 })
    // every returned move must be legal in this exact position
    const legal = c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''))
    expect(legal, `illegal AI move ${r.uci} at ${c.fen()}`).toContain(r.uci)
    c.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] })
    plies++
  }
  return { c, plies }
}

describe('AI self-play stays legal and terminates correctly', () => {
  it('beginner vs grandmaster: the strong engine wins or at least outscores', async () => {
    const { c } = await selfPlay(1, 8, 'coach', 'coach', 120)
    const st = gameStatus(c)
    // Grandmaster (black) should not lose to Beginner (white) in a game that finishes.
    if (st.over) expect(st.result).not.toBe('1-0')
    else expect(c.history().length).toBeGreaterThan(30)
  }, 120000)

  it('every personality plays a full legal game segment against another', async () => {
    for (let i = 0; i < PERSONALITIES.length; i++) {
      const a = PERSONALITIES[i].id, b = PERSONALITIES[(i + 3) % PERSONALITIES.length].id
      const { plies } = await selfPlay(4, 4, a, b, 40)
      expect(plies).toBeGreaterThan(10)
    }
  }, 240000)

  it('handles positions with few legal moves, promotion and check', async () => {
    for (const fen of ['8/P6k/8/8/8/8/8/K7 w - - 0 1', '4k3/8/8/8/8/8/4q3/4K3 w - - 0 1', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1']) {
      const c = new Chess(fen)
      if (c.isGameOver()) continue
      const r = await chooseAiMove(engine, { fen, level: LEVELS[2], personality: 'attacker', movetime: 50 })
      expect(c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''))).toContain(r.uci)
    }
  }, 60000)
})
