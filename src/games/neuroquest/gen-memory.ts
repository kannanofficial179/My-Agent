import { shuffle, type Rng } from '../shared/rng'
import type { MemoryRound } from './types'

/** tier → grid side and sequence length. Tiles in one sequence are all different, so the order is the only thing to remember. */
export const MEMORY_TIERS: { size: number; len: number }[] = [
  { size: 3, len: 3 }, { size: 3, len: 4 }, { size: 3, len: 5 }, { size: 4, len: 5 }, { size: 4, len: 6 },
  { size: 4, len: 7 }, { size: 5, len: 7 }, { size: 5, len: 8 }, { size: 5, len: 9 }, { size: 6, len: 10 },
]
const spec = (tier: number) => MEMORY_TIERS[Math.max(1, Math.min(10, tier)) - 1]
/** Time each tile stays lit, shorter as the tier rises. */
export const flashMs = (tier: number) => Math.max(420, 760 - tier * 30)

export function genMemory(rng: Rng, tier: number): MemoryRound {
  const { size, len } = spec(tier)
  const seq = shuffle(rng, Array.from({ length: size * size }, (_, i) => i)).slice(0, len)
  // never two neighbours in a row in the same row-order, e.g. 0,1,2 on tier 1 is too easy to chunk: re-roll once if the sequence is a straight run
  const run = seq.every((v, i) => i === 0 || v === seq[i - 1] + 1)
  if (run) seq.reverse()
  return { mode: 'memory', tier, size, seq, showMs: flashMs(tier), sig: `m${size}:${seq.join('.')}` }
}

export function validateMemory(r: MemoryRound): string | null {
  if (r.seq.length !== spec(r.tier).len) return 'wrong length'
  if (new Set(r.seq).size !== r.seq.length) return 'repeated tile'
  if (r.seq.some((v) => !Number.isInteger(v) || v < 0 || v >= r.size * r.size)) return 'tile outside grid'
  return null
}

/** Judge taps one at a time. The first wrong tap ends the round. */
export function judgeMemory(r: MemoryRound, taps: number[]): { correct: number; mistake: boolean; done: boolean } {
  let correct = 0
  for (let i = 0; i < taps.length && i < r.seq.length; i++) {
    if (taps[i] !== r.seq[i]) return { correct, mistake: true, done: true }
    correct++
  }
  return { correct, mistake: false, done: correct === r.seq.length }
}
