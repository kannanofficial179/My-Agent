import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Board } from './Board'

const sq = (container: HTMLElement, s: string) => container.querySelector(`[data-square="${s}"]`) as HTMLElement

describe('<Board> click-to-move', () => {
  it('moves a piece with two clicks when the move is legal', () => {
    const onMove = vi.fn()
    const { container } = render(<Board fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" movable="w" onMove={onMove} />)
    fireEvent.click(sq(container, 'e2'))
    fireEvent.click(sq(container, 'e4'))
    expect(onMove).toHaveBeenCalledWith({ from: 'e2', to: 'e4' })
  })
  it('rejects illegal moves and moves for the wrong side', () => {
    const onMove = vi.fn()
    const { container } = render(<Board fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" movable="w" onMove={onMove} />)
    fireEvent.click(sq(container, 'e2')); fireEvent.click(sq(container, 'e5'))   // too far
    fireEvent.click(sq(container, 'e7')); fireEvent.click(sq(container, 'e5'))   // black piece on white's turn
    expect(onMove).not.toHaveBeenCalled()
  })
  it('does nothing when the board is view-only', () => {
    const onMove = vi.fn()
    const { container } = render(<Board fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" onMove={onMove} />)
    fireEvent.click(sq(container, 'e2')); fireEvent.click(sq(container, 'e4'))
    expect(onMove).not.toHaveBeenCalled()
  })
  it('asks which piece to promote to and reports the choice', () => {
    const onMove = vi.fn()
    const { container } = render(<Board fen="8/P6k/8/8/8/8/8/K7 w - - 0 1" movable="w" onMove={onMove} />)
    fireEvent.click(sq(container, 'a7')); fireEvent.click(sq(container, 'a8'))
    expect(onMove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Knight' }))
    expect(onMove).toHaveBeenCalledWith({ from: 'a7', to: 'a8', promotion: 'n' })
  })
  it('allows castling by moving the king two squares', () => {
    const onMove = vi.fn()
    const { container } = render(<Board fen="r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1" movable="w" onMove={onMove} />)
    fireEvent.click(sq(container, 'e1')); fireEvent.click(sq(container, 'g1'))
    expect(onMove).toHaveBeenCalledWith({ from: 'e1', to: 'g1' })
  })
})
