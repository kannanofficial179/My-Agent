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
  for (const name of ['Pause video', 'Back 10 seconds', 'Forward 10 seconds', 'Previous video', 'Next video', 'Captions', 'Repeat']) expect(screen.getByRole('button', { name })).toBeTruthy()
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
  expect(screen.getByRole('button', { name: 'Mute' })).toBeTruthy()
  expect(screen.getByText('0:40 / 2:10')).toBeTruthy()
  const picture = screen.getByRole('group', { name: 'Video controls' }).parentElement!
  picture.getBoundingClientRect = () => ({ left: 0, width: 400 }) as DOMRect
  fireEvent.click(picture, { clientX: 380 }); fireEvent.click(picture, { clientX: 380 })
  expect(useVideo.getState().position).toBe(50)
})
