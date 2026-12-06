import { describe, it, expect } from 'vitest'
import { initial, move, whyIllegal, isSolved, optimalMoves, solve } from './logic'

describe('Tower of Hanoi', () => {
  it('only legal moves are accepted', () => {
    let s = initial(3)
    expect(whyIllegal(s, 1, 2)).toMatch(/no disk/)
    expect(move(s, 0, 0)).toBeNull()
    s = move(s, 0, 1)!                      // disk 1 → rod B
    expect(move(s, 0, 1)).toBeNull()        // disk 2 onto smaller disk 1
    expect(whyIllegal(s, 0, 1)).toMatch(/smaller/)
    expect(move(s, 0, 2)).not.toBeNull()
    expect(s.rods[0]).toEqual([3, 2]); expect(initial(3).rods[0]).toEqual([3, 2, 1]) // original untouched
  })
  it('optimal move counts', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((n) => optimalMoves(n, 3))).toEqual([1, 3, 7, 15, 31, 63, 127, 255])
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((n) => optimalMoves(n, 4))).toEqual([1, 3, 5, 9, 13, 17, 25, 33])
  })
  it('BFS solver finds exactly the optimal solution, for 3 and 4 rods', () => {
    for (const [n, r] of [[3, 3], [5, 3], [6, 3], [4, 4], [6, 4], [7, 4]] as const) {
      const sol = solve(initial(n, r)); expect(sol.length).toBe(optimalMoves(n, r))
      let s = initial(n, r); for (const [a, b] of sol) s = move(s, a, b)!; expect(isSolved(s)).toBe(true)
    }
  })
  it('hints work from the middle of a game', () => {
    let s = initial(5); s = move(s, 0, 2)!; s = move(s, 0, 1)!
    const sol = solve(s); for (const [a, b] of sol) s = move(s, a, b)!
    expect(isSolved(s)).toBe(true)
  })
})
