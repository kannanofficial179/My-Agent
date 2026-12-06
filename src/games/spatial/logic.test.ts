import { describe, it, expect } from 'vitest'
import { generate, generateSession, rotate, hflip, isRotationOf, isChiral, keyOf, matrixCell, randomPolyomino, type Level, type Qtype, type Cell } from './logic'
import { mulberry32, seededRng } from '../shared/rng'

describe('Spatial reasoning', () => {
  it('geometry helpers: four rotations return to the start; mirror twice is identity', () => {
    const s = randomPolyomino(6, mulberry32(3))
    expect(keyOf(rotate(s, 4))).toBe(keyOf(s)); expect(keyOf(hflip(hflip(s)))).toBe(keyOf(s))
    const L: Cell[] = [[0, 0], [1, 0], [2, 0], [2, 1]]
    expect(isChiral(L)).toBe(true); expect(isRotationOf(rotate(L, 1), L)).toBe(true); expect(isRotationOf(hflip(L), L)).toBe(false)
    const T: Cell[] = [[0, 0], [0, 1], [0, 2], [1, 1]]; expect(isChiral(T)).toBe(false)
  })
  it('rotation questions: exactly one option is a rotation of the target', () => {
    for (const level of ['easy', 'medium', 'hard'] as Level[]) for (let seed = 1; seed <= 40; seed++) {
      const q = generate(level, mulberry32(seed), 'rotation'); const t = (q.target as { cells: Cell[] }).cells
      const hits = q.options.map((o) => isRotationOf((o as { cells: Cell[] }).cells, t))
      expect(hits.filter(Boolean)).toHaveLength(1); expect(hits[q.answer]).toBe(true)
      expect(new Set(q.options.map((o) => keyOf((o as { cells: Cell[] }).cells))).size).toBe(4)
    }
  })
  it('mirror questions: exactly one option is the left-right mirror', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const q = generate('medium', mulberry32(seed), 'mirror'); const t = (q.target as { cells: Cell[] }).cells
      const hits = q.options.map((o) => keyOf((o as { cells: Cell[] }).cells) === keyOf(hflip(t)))
      expect(hits.filter(Boolean)).toHaveLength(1); expect(hits[q.answer]).toBe(true)
    }
  })
  it('matrix questions: the answer obeys the stated rule and is unique', () => {
    for (const level of ['easy', 'medium', 'hard'] as Level[]) for (let seed = 1; seed <= 30; seed++) {
      const q = generate(level, mulberry32(seed), 'matrix')
      const truth = JSON.stringify(matrixCell(level, 2, 2))
      const hits = q.options.map((o) => JSON.stringify((o as { cell: unknown }).cell) === truth)
      expect(hits.filter(Boolean)).toHaveLength(1); expect(hits[q.answer]).toBe(true)
      // each row and column of the visible matrix uses every shape exactly once
      for (let i = 0; i < 3; i++) { expect(new Set(q.matrix![i].map((c) => c.shape)).size).toBe(3); expect(new Set(q.matrix!.map((r) => r[i].shape)).size).toBe(3) }
    }
  })
  it('arrangement questions: exactly one option equals the 90° clockwise rotation', () => {
    for (const level of ['easy', 'medium', 'hard'] as Level[]) for (let seed = 1; seed <= 30; seed++) {
      const q = generate(level, mulberry32(seed), 'arrangement')
      const T = q.target as { cells: Cell[]; colors: string[]; size: number }; const n = T.size
      const expected = T.cells.map(([r, c], i) => `${c},${n - 1 - r}:${T.colors[i]}`).sort().join('|')
      const sigs = q.options.map((o) => { const O = o as { cells: Cell[]; colors: string[] }; return O.cells.map((c, i) => `${c.join(',')}:${O.colors[i]}`).sort().join('|') })
      expect(sigs.filter((s) => s === expected)).toHaveLength(1); expect(sigs[q.answer]).toBe(expected)
    }
  })
  it('sessions are deterministic per seed and include explanations', () => {
    const a = generateSession('medium', 5, seededRng('2026-12-06:spatial')), b = generateSession('medium', 5, seededRng('2026-12-06:spatial'))
    expect(JSON.stringify(a)).toBe(JSON.stringify(b)); expect(a.every((q) => q.explanation.length > 20)).toBe(true)
    expect(new Set(a.map((q) => q.type as Qtype)).size).toBeGreaterThan(2)
  })
})
