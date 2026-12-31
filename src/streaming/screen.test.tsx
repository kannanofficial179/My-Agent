import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ScreenControls } from '@/pages/Streaming'
import { pickCaptions, setSkipBy, useVideo } from './player'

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
  act(() => { vi.advanceTimersByTime(1100) }); expect(main().className).toContain('opacity-0')
  act(() => useVideo.setState({ status: 'buffering' })); expect(main().className).not.toContain('opacity-0'); expect(group.className).toContain('opacity-0')
})

const surface = () => { const x = screen.getByTestId('video-surface'); x.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 200 }) as DOMRect; return x }
const skipTo = (x: HTMLElement, clientX: number) => { fireEvent.click(x, { clientX }); fireEvent.click(x, { clientX }) }
const pauseShown = () => { const b = screen.getByRole('button', { name: 'Pause video', hidden: true }); return !b.className.includes('opacity-0') }

it('a skip shows only its bubble: no pause button, not even from the first tap, and YouTube’s own is hidden until it has gone', () => {
  vi.useFakeTimers(); useVideo.setState({ status: 'playing', position: 40, duration: 130, jumped: 0 })
  render(<ScreenControls more={false} hasPrevious={false} onFull={() => {}} />); act(() => { vi.advanceTimersByTime(5000) }); expect(pauseShown()).toBe(false)
  const x = surface(); fireEvent.click(x, { clientX: 380 }); act(() => { vi.advanceTimersByTime(100) }); expect(pauseShown()).toBe(false)
  fireEvent.click(x, { clientX: 380 }); expect(useVideo.getState().position).toBe(50); expect(screen.getByTestId('seek-flash').textContent).toBe('10 seconds'); expect(pauseShown()).toBe(false); expect(screen.getByTestId('skip-veil')).toBeTruthy()
  act(() => { useVideo.setState({ status: 'buffering' }) }); expect(pauseShown()).toBe(false); act(() => { useVideo.setState({ status: 'playing' }) })
  act(() => { vi.advanceTimersByTime(4100) }); expect(screen.getByTestId('skip-veil')).toBeTruthy(); act(() => { vi.advanceTimersByTime(400) }); expect(screen.queryByTestId('skip-veil')).toBeNull(); expect(pauseShown()).toBe(false)
  fireEvent.click(x, { clientX: 380 }); act(() => { vi.advanceTimersByTime(350) }); expect(pauseShown()).toBe(true)          // one tap at the side still brings the controls
})
it('the keys skip with the same bubble, which grows, and the controls step aside', () => {
  vi.useFakeTimers(); useVideo.setState({ status: 'playing', position: 40, duration: 130, jumped: 0 })
  render(<ScreenControls more={false} hasPrevious={false} onFull={() => {}} />); const group = screen.getByRole('group', { name: 'Video controls' }); expect(group.className).toContain('opacity-100')
  fireEvent.keyDown(window, { key: 'ArrowLeft' }); fireEvent.keyDown(window, { key: 'j' }); expect(screen.getByTestId('seek-flash').textContent).toBe('20 seconds'); expect(group.className).toContain('opacity-0')
  fireEvent.keyDown(window, { key: 'l' }); expect(screen.getByTestId('seek-flash').textContent).toBe('10 seconds')
})
it('a paused video keeps its play button when skipped', () => {
  useVideo.setState({ status: 'paused', position: 40, duration: 130, jumped: 0 }); render(<ScreenControls more={false} hasPrevious={false} onFull={() => {}} />)
  skipTo(surface(), 20); expect(useVideo.getState().position).toBe(30); expect(screen.getByRole('button', { name: 'Play video' }).className).not.toContain('opacity-0'); expect(screen.queryByTestId('skip-veil')).toBeNull()
})

const settings = (full = false) => { render(<ScreenControls full={full} more={false} hasPrevious={false} onFull={() => {}} />); fireEvent.click(screen.getByRole('button', { name: 'Settings' })); return (name: RegExp) => fireEvent.click(screen.getByRole('button', { name })) }
it('any speed can be set, and the choice of skip length changes what a double tap does', () => {
  useVideo.setState({ status: 'paused', position: 100, duration: 600, rate: 1, rates: [1, 2] }); const press = settings()
  press(/Playback speed/); fireEvent.click(screen.getByRole('button', { name: 'Faster' })); expect(useVideo.getState().rate).toBe(1.05); fireEvent.click(screen.getByRole('radio', { name: 'Normal' })); expect(screen.queryByRole('dialog')).toBeNull(); expect(useVideo.getState().rate).toBe(1)
  press(/^Settings$/); press(/Double-tap to skip/); fireEvent.click(screen.getByRole('radio', { name: '30 seconds' })); skipTo(surface(), 380); expect(useVideo.getState().position).toBe(130); expect(screen.getByTestId('seek-flash').textContent).toBe('30 seconds')
  expect(JSON.parse(localStorage.getItem('hobbay-video-choices')!)).toMatchObject({ skipBy: 30 }); act(() => setSkipBy(10))
})
it('captions offer the video’s languages, a translation with Tamil on top, and a size', () => {
  useVideo.setState({ status: 'paused', captions: true, pick: null, tracks: [{ code: 'en', name: 'English' }, { code: 'de', name: 'German' }], languages: [{ code: 'af', name: 'Afrikaans' }, { code: 'ta', name: 'Tamil' }] }); const press = settings()
  press(/^CaptionsOn$/); expect(screen.getAllByRole('radio').map((x) => x.textContent)).toEqual(['Off', 'On', 'English', 'German'])
  press(/Translate into/); expect(screen.getAllByRole('radio').map((x) => x.textContent)).toEqual(['Don’t translate', 'Tamil', 'Afrikaans']); fireEvent.click(screen.getByRole('radio', { name: 'Tamil' })); expect(useVideo.getState().pick).toEqual({ code: 'ta', translate: true })
  press(/^Settings$/); expect(screen.getByRole('dialog').textContent).toContain('CaptionsTamil'); act(() => { pickCaptions(null); useVideo.setState({ captions: false, tracks: [], languages: [] }) })
})
it('the quality is shown, not offered, because YouTube chooses it', () => {
  useVideo.setState({ status: 'paused', quality: 'hd1080' }); settings(); expect(screen.getByRole('dialog').textContent).toContain('Auto · 1080p'); expect(screen.queryByRole('button', { name: /Quality/ })).toBeNull(); useVideo.setState({ quality: '' })
})
it('a locked screen ignores touches until it is unlocked', () => {
  vi.useFakeTimers(); useVideo.setState({ status: 'playing', position: 40, duration: 600 }); const press = settings(true); press(/Lock screen/)
  const group = screen.getByRole('group', { name: 'Video controls' }); expect(group.className).toContain('opacity-0'); act(() => { vi.advanceTimersByTime(3100) }); expect(screen.queryByRole('button', { name: 'Tap to unlock' })).toBeNull()
  fireEvent.click(screen.getByTestId('screen-lock')); expect(group.className).toContain('opacity-0'); fireEvent.click(screen.getByRole('button', { name: 'Tap to unlock' })); expect(screen.queryByTestId('screen-lock')).toBeNull(); expect(group.className).toContain('opacity-100')
})
it('holding the picture plays at 2× only while it is held, and is not a tap', () => {
  vi.useFakeTimers(); useVideo.setState({ status: 'playing', position: 40, duration: 600, rate: 1.25 }); render(<ScreenControls more={false} hasPrevious={false} onFull={() => {}} />); const x = surface(), group = screen.getByRole('group', { name: 'Video controls' })
  fireEvent.pointerDown(x, { isPrimary: true, button: 0, clientX: 200 }); act(() => { vi.advanceTimersByTime(600) }); expect(useVideo.getState().rate).toBe(2); expect(screen.getByRole('status').textContent).toContain('2×')
  fireEvent.pointerUp(x); fireEvent.click(x, { clientX: 200 }); expect(useVideo.getState().rate).toBe(1.25); expect(group.className).toContain('opacity-0'); expect(screen.queryByRole('status')).toBeNull(); useVideo.setState({ rate: 1 })
})
it('after a skip, going for a button with the mouse brings the controls back at once', () => {
  useVideo.setState({ status: 'playing', position: 40, duration: 600 }); render(<ScreenControls more={false} hasPrevious={false} onFull={() => {}} />); const x = surface(), group = screen.getByRole('group', { name: 'Video controls' }), to = (clientX: number) => fireEvent.pointerMove(x, { pointerType: 'mouse', clientX, clientY: 50 })
  to(380); skipTo(x, 380); to(384); expect(group.className).toContain('opacity-0'); to(300); expect(group.className).toContain('opacity-100')
})
