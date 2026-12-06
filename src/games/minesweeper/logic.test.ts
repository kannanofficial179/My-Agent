import { describe, it, expect } from 'vitest'
import { newBoard, reveal, toggleFlag, chord, neighbors, adjacentMines, CONFIGS, REVEALED, FLAGGED, HIDDEN, type Level, type Board } from './logic'
import { mulberry32 } from '../shared/rng'

describe('Minesweeper', () => {
  it('first click is always safe and opens an area, on every level and many seeds', () => {
    for (const level of Object.keys(CONFIGS) as Level[]) for (let seed = 1; seed <= 40; seed++) {
      const cfg = CONFIGS[level]; const first = (seed * 37) % (cfg.w * cfg.h)
      const b = reveal(newBoard(level), first, mulberry32(seed))
      expect(b.status === 'playing' || b.status === 'won').toBe(true)
      expect(b.mine![first]).toBe(false)
      expect(b.mine!.filter(Boolean).length).toBe(cfg.mines)
      for (const n of neighbors(cfg.w, cfg.h, first)) expect(b.mine![n]).toBe(false)  // first click is a zero
    }
  })
  it('numbers equal adjacent mine counts and flood fill never reveals a mine', () => {
    const b = reveal(newBoard('intermediate'), 0, mulberry32(5))
    b.state.forEach((s, i) => { if (s === REVEALED) { expect(b.mine![i]).toBe(false); if (adjacentMines(b, i) === 0) for (const n of neighbors(b.w, b.h, i)) expect(b.state[n]).toBe(REVEALED) } })
  })
  it('hitting a mine loses and exposes mines', () => {
    let b = reveal(newBoard('beginner'), 40, mulberry32(3))
    const mineIdx = b.mine!.findIndex(Boolean)
    b = reveal(b, mineIdx, mulberry32(3))
    expect(b.status).toBe('lost'); expect(b.hit).toBe(mineIdx)
    expect(b.state[mineIdx]).toBe(REVEALED)
  })
  it('revealing all safe cells wins and flags the mines', () => {
    let b = reveal(newBoard('beginner'), 0, mulberry32(9))
    for (let i = 0; i < b.state.length && b.status === 'playing'; i++) if (!b.mine![i] && b.state[i] === HIDDEN) b = reveal(b, i, mulberry32(9))
    expect(b.status).toBe('won')
    b.mine!.forEach((m, i) => { if (m) expect(b.state[i]).toBe(FLAGGED) })
  })
  it('flags toggle, protect cells from reveal and are not allowed on revealed cells', () => {
    let b = reveal(newBoard('beginner'), 0, mulberry32(1))
    const hidden = b.state.findIndex((s) => s === HIDDEN)
    b = toggleFlag(b, hidden); expect(b.state[hidden]).toBe(FLAGGED)
    expect(reveal(b, hidden, mulberry32(1)).state[hidden]).toBe(FLAGGED)
    b = toggleFlag(b, hidden); expect(b.state[hidden]).toBe(HIDDEN)
    const rev = b.state.findIndex((s) => s === REVEALED); expect(toggleFlag(b, rev).state[rev]).toBe(REVEALED)
  })
  it('chording reveals neighbours only when flags match, and can lose on a wrong flag', () => {
    const b0: Board = { ...newBoard('beginner'), mine: Array.from({ length: 81 }, (_, i) => i === 0), status: 'playing' }
    // cell 10 (row1,col1) touches the mine at 0
    let b = reveal(b0, 10, mulberry32(1)); expect(adjacentMines(b, 10)).toBe(1)
    expect(chord(b, 10, mulberry32(1))).toBe(b)               // no flags yet → unchanged
    b = toggleFlag(b, 1)                                       // wrong flag
    const c = chord(b, 10, mulberry32(1)); expect(c.status).toBe('lost')
  })
})
