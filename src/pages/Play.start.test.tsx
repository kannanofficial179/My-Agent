import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Play from './Play'
import { useApp } from '@/store/app'
import { wipeAll } from '@/db/db'

vi.mock('@/components/GameScreen', () => ({ GameScreen: () => <div data-testid="game-screen" /> }))
const scrollTo = vi.fn()
beforeEach(async () => {
  await wipeAll(); scrollTo.mockClear()
  window.scrollTo = scrollTo as never
  useApp.setState({ profile: { name: 'Tester' } as never })
})
afterEach(cleanup)

it('a started game opens at the top of the page, not where the Start button was', async () => {
  render(<MemoryRouter><Play /></MemoryRouter>)
  await userEvent.click(screen.getAllByRole('button', { name: 'Start game' })[0])
  await screen.findByTestId('game-screen')
  await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 0 }))
})

it('Start is offered twice in the markup: in the options card for wide screens and in a bar that follows you on a phone', () => {
  render(<MemoryRouter><Play /></MemoryRouter>)
  expect(screen.getAllByRole('button', { name: 'Start game' })).toHaveLength(2)
})
