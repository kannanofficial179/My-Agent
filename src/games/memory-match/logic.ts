import type { Rng } from '../shared/rng'
import { shuffle } from '../shared/rng'

export type Level = 'small' | 'medium' | 'large' | 'huge'
export const SIZES: Record<Level, { pairs: number; cols: number }> = { small: { pairs: 4, cols: 4 }, medium: { pairs: 8, cols: 4 }, large: { pairs: 12, cols: 6 }, huge: { pairs: 18, cols: 6 } }
export interface State {
  level: Level; cards: number[]; matched: boolean[]; flipped: number[]
  moves: number; matches: number; misses: number; streak: number; bestStreak: number; done: boolean
}
export const newGame = (level: Level, rng: Rng): State => {
  const { pairs } = SIZES[level]
  const cards = shuffle(rng, Array.from({ length: pairs * 2 }, (_, i) => Math.floor(i / 2)))
  return { level, cards, matched: new Array(cards.length).fill(false), flipped: [], moves: 0, matches: 0, misses: 0, streak: 0, bestStreak: 0, done: false }
}
/** True while two non-matching cards are face up and waiting to be flipped back. */
export const awaitingResolve = (s: State) => s.flipped.length === 2

export function flip(s: State, i: number): State {
  if (s.done || s.matched[i] || s.flipped.includes(i) || s.flipped.length >= 2) return s
  const flipped = [...s.flipped, i]
  if (flipped.length < 2) return { ...s, flipped }
  const moves = s.moves + 1
  if (s.cards[flipped[0]] === s.cards[i]) {
    const matched = s.matched.slice(); matched[flipped[0]] = matched[i] = true
    const streak = s.streak + 1, matches = s.matches + 1
    return { ...s, flipped: [], matched, moves, matches, streak, bestStreak: Math.max(s.bestStreak, streak), done: matches === SIZES[s.level].pairs }
  }
  return { ...s, flipped, moves, misses: s.misses + 1, streak: 0 }
}
/** Turn mismatched cards face down. Also used when restoring a saved game. */
export const resolve = (s: State): State => (s.flipped.length === 2 ? { ...s, flipped: [] } : s)

export const accuracy = (s: State) => (s.moves ? s.matches / s.moves : 0)
/** Score rewards efficiency: perfect play (moves == pairs) scores pairs×100. */
export const score = (s: State, ms: number) => Math.max(0, Math.round(SIZES[s.level].pairs * 100 - Math.max(0, s.moves - SIZES[s.level].pairs) * 15 - ms / 2000))
