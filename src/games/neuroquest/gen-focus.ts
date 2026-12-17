import { pick, randInt, shuffle, type Rng } from '../shared/rng'
import type { FocusCell, FocusRound } from './types'

/** Pairs of glyphs that look alike. Harder tiers use the closer pairs. */
export const SIMILAR: string[][] = [
  ['O', 'Q'], ['b', 'd'], ['p', 'q'], ['E', 'F'], ['C', 'G'], ['n', 'u'], ['6', '9'], ['M', 'W'],
  ['I', 'l'], ['0', 'O'], ['2', 'Z'], ['5', 'S'], ['B', '8'], ['D', 'O'], ['R', 'P'], ['h', 'n'],
]
/** tier → easiest pairs first. */
const PAIRS_BY_TIER = (tier: number) => SIMILAR.slice(0, Math.min(SIMILAR.length, 4 + tier * 1.2 | 0))
export const FOCUS_SIZES = [3, 3, 4, 4, 5, 5, 6, 6, 7, 7]
export const focusLimitMs = (tier: number) => Math.max(2500, 6500 - (tier - 1) * 450)

/** One glyph differs from all the others. `rot` adds a second way for the odd cell to differ (a turned glyph) on harder tiers. */
export function genFocus(rng: Rng, tier: number, sizeOverride?: number): FocusRound {
  const t = Math.max(1, Math.min(10, tier))
  const size = sizeOverride ?? FOCUS_SIZES[t - 1]
  const [a, b] = shuffle(rng, pick(rng, PAIRS_BY_TIER(t)))
  const n = size * size, target = randInt(rng, 0, n - 1)
  const noisy = t >= 5   // colour noise on the distractors from tier 5: it never marks the target
  const cells: FocusCell[] = Array.from({ length: n }, (_, i) => ({ glyph: i === target ? b : a, rot: 0, hue: noisy ? randInt(rng, 0, 3) : 0 }))
  return { mode: 'focus', tier: t, size, cells, target, limitMs: focusLimitMs(t), sig: `f${size}:${a}${b}:${target}` }
}

export function validateFocus(r: FocusRound): string | null {
  if (r.cells.length !== r.size * r.size) return 'grid size'
  const counts = new Map<string, number>(); r.cells.forEach((c) => counts.set(c.glyph, (counts.get(c.glyph) ?? 0) + 1))
  if (counts.size !== 2) return 'need exactly two glyphs'
  const singles = [...counts.entries()].filter(([, n]) => n === 1)
  if (singles.length !== 1) return 'not exactly one odd cell'
  return r.cells[r.target].glyph === singles[0][0] ? null : 'target is not the odd cell'
}
