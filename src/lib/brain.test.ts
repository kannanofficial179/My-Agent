import { describe, it, expect } from 'vitest'
import { Chess } from 'chess.js'
import { makeExercises, weakPawns, fenToMap, placementToFen, type Exercise, type ModuleId } from './brain'

function rng(seed: number) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

const MODS: ModuleId[] = ['visual', 'tactics', 'strategy', 'memory', 'calc']

describe('brain-training generators produce internally consistent exercises', () => {
  for (const m of MODS) {
    it(`${m}: answers exist and are valid (all difficulties)`, async () => {
      for (const d of [1, 2, 3] as const) {
        const ex = await makeExercises(m, d, 25, rng(d * 100 + m.length))
        for (const e of ex as Exercise[]) {
          expect(e.prompt.length).toBeGreaterThan(5)
          if (e.kind !== 'rebuild') expect(() => new Chess(e.fen)).not.toThrow()
          if (e.kind === 'choice') {
            expect(e.correct.length).toBeGreaterThan(0)
            for (const c of e.correct) expect(e.options[c]).toBeTruthy()
            expect(new Set(e.options).size).toBe(e.options.length)
          }
          if (e.kind === 'squares') expect(e.targets.length).toBeGreaterThan(0)
          if (e.kind === 'move') {
            expect(e.answers.length).toBeGreaterThan(0)
            for (const a of e.answers) { const c = new Chess(e.fen); expect(() => c.move({ from: a.slice(0, 2), to: a.slice(2, 4), promotion: a[4] })).not.toThrow(); expect(c.isCheckmate()).toBe(true) }
          }
          if (e.kind === 'diff') { expect(e.targets.length).toBeGreaterThan(0); const A = fenToMap(e.fen), B = fenToMap(e.fenB); for (const t of e.targets) expect(A[t] !== B[t]).toBe(true) }
        }
      }
    })
  }
  it('weak pawn detection finds isolated and doubled pawns', () => {
    expect(weakPawns('4k3/8/8/8/8/2P5/P1P5/4K3 w - - 0 1', 'w').sort()).toEqual(['a2', 'c2', 'c3'])
    expect(weakPawns('4k3/pp6/8/8/8/8/PPP5/4K3 w - - 0 1', 'w')).toEqual([])
  })
  it('fen placement round-trips', () => {
    const m = fenToMap('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1')
    expect(placementToFen(m).split(' ')[0]).toBe('r3k2r/8/8/8/8/8/8/R3K2R')
  })
})
