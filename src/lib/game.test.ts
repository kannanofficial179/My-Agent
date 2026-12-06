import { describe, it, expect } from 'vitest'
import { Chess } from 'chess.js'
import { replay, timeoutResult, buildPgn, fmtClock } from './game'
import { START_FEN, gameStatus, reasonText } from './chessUtils'

describe('chess rules (via chess.js, never hand-rolled)', () => {
  it('rejects illegal moves', () => {
    const c = new Chess()
    expect(() => c.move({ from: 'e2', to: 'e5' })).toThrow()
    expect(() => c.move({ from: 'e7', to: 'e5' })).toThrow() // wrong side
    expect(() => c.move('Ke2')).toThrow()
  })
  it('handles castling rights and conditions', () => {
    const ok = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')
    expect(ok.moves()).toEqual(expect.arrayContaining(['O-O', 'O-O-O']))
    const blocked = new Chess('r3k2r/8/8/8/8/8/8/RN2K1NR w KQkq - 0 1')
    expect(blocked.moves()).not.toContain('O-O')
    const throughCheck = new Chess('r3k2r/8/8/8/8/5r2/8/R3K2R w KQkq - 0 1')
    expect(throughCheck.moves()).not.toContain('O-O') // f1 attacked
    const inCheck = new Chess('r3k2r/8/8/8/4r3/8/8/R3K2R w KQkq - 0 1')
    expect(inCheck.moves()).not.toContain('O-O')
    const moved = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w kq - 0 1')
    expect(moved.moves()).not.toContain('O-O')
  })
  it('en passant only immediately after the double step', () => {
    const c = new Chess()
    for (const m of ['e4', 'a6', 'e5', 'd5']) c.move(m)
    expect(c.moves()).toContain('exd6')
    c.move('Nf3'); c.move('a5')
    expect(c.moves()).not.toContain('exd6')
  })
  it('promotion: four choices, required', () => {
    const c = new Chess('8/P6k/8/8/8/8/8/K7 w - - 0 1')
    expect(c.moves({ square: 'a7' }).sort()).toEqual(['a8=B', 'a8=N', 'a8=Q', 'a8=R'])
    expect(c.move({ from: 'a7', to: 'a8', promotion: 'n' }).san).toBe('a8=N')
  })
  it('detects checkmate (fool\'s mate), stalemate and insufficient material', () => {
    const m = replay(START_FEN, ['f3', 'e5', 'g4', 'Qh4#'])
    expect(gameStatus(m.chess)).toMatchObject({ over: true, result: '0-1', reason: 'checkmate' })
    const s = gameStatus(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'))
    expect(s).toMatchObject({ over: true, result: '1/2-1/2', reason: 'stalemate' })
    expect(gameStatus(new Chess('8/8/8/4k3/8/3K4/8/8 w - - 0 1')).reason).toBe('insufficient')
    expect(gameStatus(new Chess('8/8/8/4k3/8/3KB3/8/8 w - - 0 1')).reason).toBe('insufficient')
  })
  it('detects threefold repetition and the fifty-move rule', () => {
    const moves = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8']
    const r = replay(START_FEN, moves)
    expect(gameStatus(r.chess)).toMatchObject({ over: true, reason: 'threefold' })
    expect(reasonText('threefold', '1/2-1/2')).toMatch(/threefold/)
    const fifty = new Chess('8/8/4k3/8/8/4K3/4R3/8 w - - 100 80')
    expect(gameStatus(fifty).reason).toBe('fifty')
  })
  it('undo restores the exact position', () => {
    const r = replay(START_FEN, ['e4', 'e5', 'Nf3'])
    const back = replay(START_FEN, ['e4', 'e5'])
    const c = new Chess(); c.move('e4'); c.move('e5'); c.move('Nf3'); c.undo()
    expect(c.fen()).toBe(back.chess.fen())
    expect(r.fens).toHaveLength(4)
  })
})

describe('game helpers', () => {
  it('flag fall: win unless the opponent cannot mate', () => {
    const lone = new Chess('8/8/4k3/8/8/4K3/8/7B w - - 0 1')
    expect(timeoutResult(lone, 'b')).toEqual({ result: '1/2-1/2', reason: 'insufficient' }) // white has K+B only → can't mate
    const heavy = new Chess('8/8/4k3/8/8/4K3/8/7R w - - 0 1')
    expect(timeoutResult(heavy, 'b')).toEqual({ result: '1-0', reason: 'timeout' })
  })
  it('exports PGN with headers that re-import to the same position', () => {
    const r = replay(START_FEN, ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])
    const pgn = buildPgn({ white: { name: 'You', kind: 'human' }, black: { name: 'Stockfish', kind: 'ai' }, sans: r.moves.map((m) => m.san), startFen: START_FEN, result: '*', createdAt: Date.UTC(2026, 0, 2), timeControl: { baseMs: 300000, incMs: 0 } })
    expect(pgn).toContain('[White "You"]')
    expect(pgn).toContain('[TimeControl "300+0"]')
    const c = new Chess(); c.loadPgn(pgn)
    expect(c.fen()).toBe(r.chess.fen())
  })
  it('formats clocks', () => {
    expect(fmtClock(65_000)).toBe('1:05')
    expect(fmtClock(4_200)).toBe('0:04.2')
    expect(fmtClock(3_725_000)).toBe('1:02:05')
    expect(fmtClock(-5)).toBe('0:00.0')
  })
})
