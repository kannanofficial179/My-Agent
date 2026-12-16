import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import type { Video } from '@/db/types'

const made = vi.fn()
const destroyed = vi.fn()
vi.mock('@/music/backends', async (original) => ({
  ...(await original<typeof import('@/music/backends')>()),
  loadYouTubeApi: async () => ({ Player: class { constructor() { made() } destroy() { destroyed() } getCurrentTime() { return 0 } getDuration() { return 0 } isMuted() { return false } } }),
}))

import { useVideo } from './player'
import VideoStage from './VideoStage'

it('leaving Streaming turns the player into a mini player without destroying it', async () => {
  act(() => useVideo.setState({ front: true, status: 'playing', video: { id: 'v1', youtubeVideoId: 'abc', title: 'A video', category: 'other', sourceUrl: 'https://youtu.be/abc', addedAt: 1 } as unknown as Video }))
  render(
    <MemoryRouter initialEntries={['/streaming']}>
      <VideoStage />
      <Routes><Route path="/streaming" element={<Link to="/notes">leave</Link>} /><Route path="/notes" element={<p>notes page</p>} /></Routes>
    </MemoryRouter>,
  )
  await waitFor(() => expect(made).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('region', { name: 'Video player' })).toBeTruthy()
  fireEvent.click(screen.getByText('leave'))
  expect(screen.getByText('notes page')).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Video mini player' })).toBeTruthy()
  expect(destroyed).not.toHaveBeenCalled()
  expect(made).toHaveBeenCalledTimes(1)
  expect(useVideo.getState().status).toBe('playing')
  fireEvent.click(screen.getByRole('button', { name: 'Open full video player' }))
  expect(screen.getByRole('region', { name: 'Video player' })).toBeTruthy()
  expect(destroyed).not.toHaveBeenCalled()
})
