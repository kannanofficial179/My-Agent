// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createNodeEngine } from '@/test/nodeEngine'
import type { UciEngine } from '@/engine/uci'
import { LESSONS } from './lessons'

let engine: UciEngine
beforeAll(async () => { engine = await createNodeEngine() }, 60000)
afterAll(() => engine.terminate())

describe('lesson quiz answers are confirmed by Stockfish', () => {
  for (const l of LESSONS) {
    it(l.title, async () => {
      for (const s of l.steps) {
        if (s.type !== 'quiz' || s.accept || s.demo) continue
        const r = await engine.search(s.fen, { depth: 14, multipv: 3 })
        const topMoves = r.lines.map((x) => x.pv[0])
        // The primary answer must be the engine's best, or tied within the top lines as an accepted answer.
        expect(s.answers, `${s.prompt} (engine best ${r.bestmove})`).toContain(r.bestmove)
        void topMoves
      }
    }, 90000)
  }
})
