import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { patchShare } from '../settings'
import { HOLD_MS, ShareIcon } from './ShareButton'

const tapped = vi.fn()
const setup = () => render(
  <MemoryRouter>
    <p>elsewhere</p>
    <div data-share-host>
      <span onClick={tapped}>Mail</span>
      <button>Edit</button>
      <ShareIcon build={() => ({}) as never} label="Share Mail" />
    </div>
  </MemoryRouter>,
)
const share = () => screen.queryByRole('button', { name: 'Share Mail' })
const hold = (el: Element, ms: number) => { fireEvent.pointerDown(el); act(() => { vi.advanceTimersByTime(ms) }); fireEvent.pointerUp(el); fireEvent.click(el) }

describe('share on long press', () => {
  beforeEach(() => { vi.useFakeTimers(); tapped.mockClear(); patchShare({ enabled: true }) })
  afterEach(() => { vi.useRealTimers() })

  it('is hidden at first and stays hidden after an ordinary tap', () => {
    setup()
    expect(share()).toBeNull()
    hold(screen.getByText('Mail'), 100)
    expect(share()).toBeNull()
    expect(tapped).toHaveBeenCalledTimes(1)
  })
  it('appears after holding the item, without also tapping it, and goes away on a touch outside', () => {
    setup()
    hold(screen.getByText('Mail'), HOLD_MS)
    expect(share()).not.toBeNull()
    expect(tapped).not.toHaveBeenCalled()
    fireEvent.pointerDown(screen.getByText('elsewhere'))
    expect(share()).toBeNull()
  })
  it('is not brought up by holding another button on the item', () => {
    setup()
    hold(screen.getByRole('button', { name: 'Edit' }), HOLD_MS)
    expect(share()).toBeNull()
  })
})
