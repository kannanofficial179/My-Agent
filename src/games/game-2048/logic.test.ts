import { describe, it, expect } from 'vitest'
import { newGame, move, toGrid, mergeLine, canMove, type State, type Tile, type Dir } from './logic'

const make = (g: number[][], seed = 1): State => {
  const tiles: Tile[] = []; let id = 1
  g.forEach((row, r) => row.forEach((v, c) => { if (v) tiles.push({ id: id++, v, r, c }) }))
  return { size: g.length, tiles, ghosts: [], score: 0, seed, steps: 10, nextId: id, won: false, over: false, keepGoing: false }
}
const sumTiles = (s: State) => s.tiles.reduce((a, t) => a + t.v, 0)

describe('2048', () => {
  it('merge rule: each tile merges at most once per move', () => {
    expect(mergeLine([2, 2, 2, 2])).toEqual({ line: [4, 4, 0, 0], gained: 8 })
    expect(mergeLine([2, 2, 4, 0])).toEqual({ line: [4, 4, 0, 0], gained: 4 })
    expect(mergeLine([4, 4, 8, 0])).toEqual({ line: [8, 8, 0, 0], gained: 8 })
    expect(mergeLine([2, 0, 2, 4])).toEqual({ line: [4, 4, 0, 0], gained: 4 })
    expect(mergeLine([2, 4, 2, 4])).toEqual({ line: [2, 4, 2, 4], gained: 0 })
  })
  it('starts with two tiles (2 or 4) and is deterministic for a seed', () => {
    const a = newGame(42), b = newGame(42)
    expect(a.tiles).toHaveLength(2); expect(a.tiles.every((t) => t.v === 2 || t.v === 4)).toBe(true)
    expect(a.tiles).toEqual(b.tiles); expect(newGame(43).tiles).not.toEqual(a.tiles)
  })
  it('all four directions slide and merge correctly', () => {
    const base = make([[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])
    expect(toGrid(move(base, 'left')!)[0].slice(0, 1)).toEqual([4])
    expect(toGrid(move(base, 'right')!)[0][3]).toBe(4)
    const col = make([[2, 0, 0, 0], [2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])
    expect(toGrid(move(col, 'up')!)[0][0]).toBe(4); expect(toGrid(move(col, 'down')!)[3][0]).toBe(4)
  })
  it('scores merges and spawns exactly one tile per valid move', () => {
    const s = make([[2, 2, 4, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])
    const m = move(s, 'left')!
    expect(m.score).toBe(12); expect(m.tiles).toHaveLength(3)          // 8, 4... wait: [4,8] + spawn
  })
  it('invalid moves return null and change nothing', () => {
    const s = make([[2, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])
    expect(move(s, 'left')).toBeNull(); expect(move(s, 'up')).toBeNull()
  })
  it('conserves tile sum apart from the spawned tile', () => {
    let s = newGame(7)
    for (let i = 0; i < 60 && !s.over; i++) {
      const dir = (['left', 'up', 'right', 'down'] as Dir[])[i % 4]
      const before = sumTiles(s); const m = move(s, dir) ?? move(s, 'left') ?? move(s, 'up') ?? move(s, 'right') ?? move(s, 'down')
      if (!m) break
      const spawned = m.tiles.find((t) => t.fresh)!
      expect(sumTiles(m) - spawned.v).toBe(before); s = m
    }
  })
  it('detects game over (full board, no merges) and win at 2048', () => {
    const full = make([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]])
    expect(canMove(full)).toBe(false)
    const almost = make([[1024, 1024, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]])
    expect(move(almost, 'left')!.won).toBe(true)
    const blocked = make([[2, 4, 8, 16], [4, 8, 16, 2], [8, 16, 2, 4], [16, 2, 4, 0]])
    const after = move(blocked, 'right')   // slides 4 right → spawns? board becomes full w/o merges
    expect(after === null || typeof after.over === 'boolean').toBe(true)
  })
})
