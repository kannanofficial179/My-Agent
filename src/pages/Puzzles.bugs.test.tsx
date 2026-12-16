import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Puzzles from './Puzzles'
import { useApp } from '@/store/app'
import type { Profile } from '@/db/types'

vi.mock('@/data/puzzles', () => {
  const make = (id: string, rating: number) => ({ id, rating, fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', solution: ['a1a8'], themes: [], tier: id, goal: 'material', explanation: '' })
  const PUZZLES = ['one', 'two', 'three', 'four', 'five', 'six'].map((id, i) => make(id, 800 + i))
  return { PUZZLES, CATEGORIES: [{ id: 'all', label: 'All' }], THEME_LABEL: {}, dailyPuzzle: () => PUZZLES[0] }
})
vi.mock('@/components/Board', () => ({
  Board: ({ onMove }: { onMove: (m: { from: string; to: string }) => void }) => (<>
    <button onClick={() => onMove({ from: 'a1', to: 'a8' })}>right move</button>
    <button onClick={() => onMove({ from: 'a1', to: 'a2' })}>wrong move</button>
  </>),
}))
vi.mock('@/db/db', async (orig) => ({
  ...(await orig<object>()),
  getPuzzleProgress: async () => [], putPuzzleProgress: async () => {}, addPuzzleAttempt: async () => {}, bumpDaily: async () => {}, addTraining: async () => {},
}))
vi.mock('@/lib/sound', () => ({ sfx: new Proxy({}, { get: () => () => {} }), configureSound: () => {} }))

beforeEach(() => {
  useApp.setState({
    profile: { puzzleRating: 800, puzzleStreak: { current: 0, best: 0 } } as Profile,
    patchProfile: async () => {}, award: async () => {}, notify: () => {},
  })
  render(<MemoryRouter><Puzzles /></MemoryRouter>)
})
afterEach(cleanup)

const click = async (name: string | RegExp) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })) }) }

it('solving a puzzle after pressing Retry shows it as solved', async () => {
  await click('Show solution')
  await click('Retry')
  await click('right move')
  expect(screen.getByRole('status').textContent).toMatch(/Solved/)
  expect(screen.getByRole('button', { name: 'Next puzzle' })).toBeInTheDocument()
})

it('Skip in the timed challenge moves on to a different puzzle', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  await act(async () => { fireEvent.click(screen.getByRole('radio', { name: /Timed/ })) })
  await click('Start')
  const tier = () => screen.getByText(/^(one|two|three|four|five|six)$/).textContent
  const first = tier()
  await click('Skip')
  expect(tier()).not.toBe(first)
})
