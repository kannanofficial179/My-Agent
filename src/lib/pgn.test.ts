import { describe, it, expect } from 'vitest'
import { importPgn, splitPgn } from './pgn'

const G1 = `[Event "A"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0`
const G2 = `[Event "B"]\n[White "Carol"]\n[Black "Dan"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1`

describe('PGN import', () => {
  it('imports multiple games and keeps names/results', () => {
    const out = importPgn(`${G1}\n\n${G2}`)
    expect(out.errors).toEqual([])
    expect(out.games).toHaveLength(2)
    expect(out.games[0]).toMatchObject({ white: { name: 'Alice' }, result: '1-0', status: 'finished' })
    expect(out.games[1]).toMatchObject({ result: '0-1', reason: 'checkmate' })
    expect(out.games[1].sans).toEqual(['f3', 'e5', 'g4', 'Qh4#'])
  })
  it('reports errors without throwing', () => {
    const out = importPgn('[Event "x"]\n\n1. e4 e5 2. Qxx9 *')
    expect(out.games).toHaveLength(0)
    expect(out.errors.length).toBe(1)
    expect(importPgn('').games).toEqual([])
    expect(splitPgn('')).toEqual([])
  })
  it('imports a bare move list as an unfinished game', () => {
    const out = importPgn('1. d4 d5 2. c4 *')
    expect(out.games[0].status).toBe('active')
  })
})
