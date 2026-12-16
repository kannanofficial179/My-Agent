import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Minesweeper from './Game'

vi.mock('../shared/hooks', () => ({
  gameSfx: { tap: () => {}, win: () => {}, bad: () => {}, good: () => {} },
  useLoadedSave: () => ({ loading: false, saved: null }),
  usePersist: () => {},
  useStopwatch: () => timer,
}))
vi.mock('@/db/games', () => ({ getStats: () => new Promise(() => {}) }))
const timer = { ms: 0, getMs: () => 0, reset: () => {} }

// jsdom has no PointerEvent, so pointerType would otherwise be dropped
const touch = (type: string, el: Element) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true })
  Object.defineProperty(e, 'pointerType', { value: 'touch' })
  act(() => { el.dispatchEvent(e) })
}
const cell = () => screen.getAllByRole('gridcell')[0]
const label = () => cell().getAttribute('aria-label')

beforeEach(() => { vi.useFakeTimers(); render(<MemoryRouter><Minesweeper /></MemoryRouter>) })
afterEach(() => { cleanup(); vi.useRealTimers() })

it('a touch the browser takes over for scrolling does not place a flag', () => {
  touch('pointerdown', cell()); touch('pointercancel', cell())
  act(() => { vi.advanceTimersByTime(1000) })
  expect(label()).toContain('hidden')
})

it('Android’s contextmenu after the long-press timer keeps the flag', () => {
  touch('pointerdown', cell())
  act(() => { vi.advanceTimersByTime(450) })
  expect(label()).toContain('flagged')
  fireEvent.contextMenu(cell())
  expect(label()).toContain('flagged')
})

it('contextmenu arriving before the timer flags once', () => {
  touch('pointerdown', cell())
  fireEvent.contextMenu(cell())
  act(() => { vi.advanceTimersByTime(1000) })
  expect(label()).toContain('flagged')
})

it('right-click with a mouse still toggles', () => {
  fireEvent.contextMenu(cell()); expect(label()).toContain('flagged')
  fireEvent.contextMenu(cell()); expect(label()).toContain('hidden')
})
