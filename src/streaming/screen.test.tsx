import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ScreenControls } from '@/pages/Streaming'
import { useVideo } from './player'

afterEach(() => { vi.useRealTimers(); act(() => useVideo.setState({ status: 'idle' })) })

it('draws the controls on the picture, fades them while playing and brings them back with a tap', () => {
  vi.useFakeTimers()
  useVideo.setState({ status: 'playing', position: 65, duration: 130 })
  render(<ScreenControls more={false} hasPrevious={false} onFull={() => {}} />)
  const group = screen.getByRole('group', { name: 'Video controls' })
  for (const name of ['Pause video', 'Captions', 'Settings']) expect(screen.getByRole('button', { name })).toBeTruthy()
  // skipping is a double tap, and a video on its own has nothing before or after it
  for (const name of ['Back 10 seconds', 'Forward 10 seconds', 'Previous video', 'Next video']) expect(screen.queryByRole('button', { name })).toBeNull()
  expect(screen.getByText('1:05 / 2:10')).toBeTruthy()
  act(() => { vi.advanceTimersByTime(4000) })
  expect(group.className).toContain('opacity-0')
  fireEvent.click(group.parentElement!)
  expect(group.className).toContain('opacity-100')
  // showing the buttons must not shade the picture
  expect(group.parentElement!.innerHTML).not.toMatch(/bg-black\/30|bg-gradient/)
})

it('full screen floats the same buttons, and a double tap on a side skips ten seconds', () => {
  useVideo.setState({ status: 'paused', position: 40, duration: 130 })
  render(<ScreenControls full more={false} hasPrevious={false} onFull={() => {}} />)
  expect(screen.queryByRole('button', { name: /mute/i })).toBeNull(); expect(screen.queryByLabelText('Video volume')).toBeNull()          // the phone's own keys, or the arrows
  fireEvent.keyDown(window, { key: 'ArrowDown' }); expect(useVideo.getState().volume).toBe(95); expect(screen.getByRole('status').textContent).toBe('Volume 95%')
  expect(screen.getByText('0:40 / 2:10')).toBeTruthy()
  const picture = screen.getByRole('group', { name: 'Video controls' }).parentElement!
  picture.getBoundingClientRect = () => ({ left: 0, width: 400 }) as DOMRect
  fireEvent.click(picture, { clientX: 380 }); fireEvent.click(picture, { clientX: 380 })
  expect(useVideo.getState().position).toBe(50)
})

it('offers previous and next in a queue, and keeps speed and loop behind the settings button', () => {
  useVideo.setState({ status: 'paused', position: 0, duration: 130, rate: 1, rates: [0.5, 1, 1.5], repeat: false })
  render(<ScreenControls more hasPrevious={false} onFull={() => {}} />)
  expect((screen.getByRole('button', { name: 'Next video' }) as HTMLButtonElement).disabled).toBe(false)
  expect((screen.getByRole('button', { name: 'Previous video' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
  const sheet = screen.getByRole('dialog', { name: 'Video settings' })
  fireEvent.click(screen.getByRole('button', { name: /Loop video/ })); expect(useVideo.getState().repeat).toBe(true)
  expect(sheet.textContent).toContain('Normal')
  fireEvent.click(screen.getByRole('button', { name: /Playback speed/ }))
  expect(screen.getAllByRole('radio').map((x) => x.textContent)).toEqual(['0.5×', 'Normal', '1.5×'])
  fireEvent.keyDown(window, { key: 'Escape' }); expect(screen.queryByRole('dialog')).toBeNull()
  useVideo.setState({ repeat: false })
})

it('full screen has a way out at the top left, like YouTube, and the small player does not', () => {
  const out = vi.fn()
  useVideo.setState({ status: 'paused', position: 0, duration: 130 })
  const { unmount } = render(<ScreenControls full more={false} hasPrevious={false} onFull={out} />)
  fireEvent.click(screen.getByRole('button', { name: 'Leave full screen' }))
  expect(out).toHaveBeenCalledTimes(1)
  unmount()
  render(<ScreenControls more={false} hasPrevious={false} onFull={() => {}} />)
  expect(screen.queryByRole('button', { name: 'Leave full screen' })).toBeNull()
})

it('shows how far a double tap skipped, and it adds up on the same side', () => {
  vi.useFakeTimers()
  useVideo.setState({ status: 'paused', position: 40, duration: 130 })
  render(<ScreenControls full more={false} hasPrevious={false} onFull={() => {}} />)
  const picture = screen.getByRole('group', { name: 'Video controls' }).parentElement!
  picture.getBoundingClientRect = () => ({ left: 0, width: 400 }) as DOMRect
  const dbl = () => { fireEvent.click(picture, { clientX: 380 }); fireEvent.click(picture, { clientX: 380 }) }
  dbl(); expect(screen.getByTestId('seek-flash').textContent).toContain('10 seconds')
  fireEvent.click(picture, { clientX: 380 })     // once you are skipping, each further tap on that side adds ten more
  expect(screen.getByTestId('seek-flash').textContent).toContain('20 seconds')
  act(() => { vi.advanceTimersByTime(1000) })
  expect(screen.queryByTestId('seek-flash')).toBeNull()
})

it('swiping down leaves full screen; in the small player it does nothing; sideways does nothing', () => {
  const out = vi.fn()
  useVideo.setState({ status: 'paused', position: 0, duration: 130 })
  const { unmount } = render(<ScreenControls full more={false} hasPrevious={false} onFull={out} />)
  const picture = screen.getByRole('group', { name: 'Video controls' }).parentElement!
  const swipe = (from: [number, number], to: [number, number]) => { fireEvent.touchStart(picture, { touches: [{ clientX: from[0], clientY: from[1] }] }); fireEvent.touchEnd(picture, { changedTouches: [{ clientX: to[0], clientY: to[1] }] }) }
  swipe([200, 100], [205, 300]); expect(out).toHaveBeenCalledTimes(1)
  swipe([200, 100], [380, 130]); expect(out).toHaveBeenCalledTimes(1)
  unmount()
  const small = vi.fn()
  render(<ScreenControls more={false} hasPrevious={false} onFull={small} />)
  const p2 = screen.getByRole('group', { name: 'Video controls' }).parentElement!
  fireEvent.touchStart(p2, { touches: [{ clientX: 200, clientY: 10 }] }); fireEvent.touchEnd(p2, { changedTouches: [{ clientX: 200, clientY: 300 }] })
  expect(small).not.toHaveBeenCalled()
})

it('when the app has turned the player sideways, left and right follow the picture, not the screen', () => {
  useVideo.setState({ status: 'paused', position: 40, duration: 130 })
  render(<ScreenControls full turned more={false} hasPrevious={false} onFull={() => {}} />)
  const picture = screen.getByRole('group', { name: 'Video controls' }).parentElement!
  picture.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 780 }) as DOMRect
  // the picture's right edge is the bottom of the screen
  fireEvent.click(picture, { clientX: 180, clientY: 760 }); fireEvent.click(picture, { clientX: 180, clientY: 760 })
  expect(useVideo.getState().position).toBe(50)
})

it('shows the loading sign instead of the pause symbol while the video is buffering', () => {
  useVideo.setState({ status: 'buffering', position: 5, duration: 130 })
  const { container } = render(<ScreenControls more={false} hasPrevious={false} onFull={() => {}} />)
  expect(container.querySelector('.song-ring')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Pause video' })).toBeTruthy()
})

it('full screen always has previous and next, also for a video on its own', () => {
  useVideo.setState({ status: 'paused', position: 0, duration: 130 }); render(<ScreenControls full more={false} hasPrevious={false} onFull={() => {}} />)
  for (const name of ['Previous video', 'Next video']) expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(false)
  expect(screen.queryByRole('button', { name: /zoom/i })).toBeNull()
})

it('keeps its button over YouTube’s own for as long as that shows, also when the controls have faded', () => {
  vi.useFakeTimers(); useVideo.setState({ status: 'buffering', position: 5, duration: 130 }); render(<ScreenControls full more={false} hasPrevious={false} onFull={() => {}} />)
  const main = () => screen.getByRole('button', { name: 'Pause video' }), group = screen.getByRole('group', { name: 'Video controls' })
  act(() => { vi.advanceTimersByTime(6000) }); expect(group.className).toContain('opacity-0'); expect(main().className).not.toContain('opacity-0')        // still loading
  act(() => useVideo.setState({ status: 'playing' })); act(() => { vi.advanceTimersByTime(3300) }); expect(main().className).not.toContain('opacity-0')
  act(() => { vi.advanceTimersByTime(600) }); expect(main().className).toContain('opacity-0')
  act(() => useVideo.setState({ status: 'buffering' })); expect(main().className).not.toContain('opacity-0'); expect(group.className).toContain('opacity-0')
})
