import { describe, it, expect } from 'vitest'
import { newGame, flip, resolve, SIZES, accuracy, score, type Level, type State } from './logic'
import { mulberry32 } from '../shared/rng'

describe('Memory Match', () => {
  it('every board has exactly two of each symbol, for all sizes', () => {
    for (const l of Object.keys(SIZES) as Level[]) {
      const s = newGame(l, mulberry32(1)); const counts = new Map<number, number>()
      s.cards.forEach((c) => counts.set(c, (counts.get(c) ?? 0) + 1))
      expect(s.cards).toHaveLength(SIZES[l].pairs * 2); expect([...counts.values()].every((v) => v === 2)).toBe(true)
    }
  })
  it('matching pairs stay face up; mismatches wait to be resolved; a third flip is blocked', () => {
    let s = newGame('small', mulberry32(3))
    const a = 0, same = s.cards.findIndex((c, i) => i !== a && c === s.cards[a]), other = s.cards.findIndex((c) => c !== s.cards[a])
    let m = flip(flip(s, a), other); expect(m.moves).toBe(1); expect(m.flipped).toHaveLength(2); expect(m.misses).toBe(1)
    const blocked = flip(m, same); expect(blocked).toBe(m)                       // cannot flip a third card
    m = resolve(m); expect(m.flipped).toEqual([])
    s = flip(flip(m, a), same); expect(s.matched[a] && s.matched[same]).toBe(true); expect(s.matches).toBe(1); expect(s.streak).toBe(1)
  })
  it('flipping the same or a matched card does nothing', () => {
    let s = newGame('small', mulberry32(5)); s = flip(s, 0); expect(flip(s, 0)).toBe(s)
    const same = s.cards.findIndex((c, i) => i && c === s.cards[0]); s = flip(s, same)
    expect(flip(s, 0)).toBe(s)
  })
  it('a perfect game finishes in `pairs` moves with 100% accuracy; completion is detected', () => {
    let s: State = newGame('medium', mulberry32(9))
    for (let sym = 0; sym < SIZES.medium.pairs; sym++) { const idx = s.cards.map((c, i) => (c === sym ? i : -1)).filter((i) => i >= 0); s = flip(flip(s, idx[0]), idx[1]) }
    expect(s.done).toBe(true); expect(s.moves).toBe(8); expect(accuracy(s)).toBe(1); expect(s.bestStreak).toBe(8)
    expect(score(s, 0)).toBe(800)
  })
  it('is deterministic for a seed (daily challenge)', () => {
    expect(newGame('medium', mulberry32(77)).cards).toEqual(newGame('medium', mulberry32(77)).cards)
  })
})
