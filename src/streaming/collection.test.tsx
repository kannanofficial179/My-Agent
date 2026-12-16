import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { getDb } from '@/db/db'
import { useApp } from '@/store/app'
import Streaming from '@/pages/Streaming'
import * as player from './player'
import * as lib from './library'

let navigate: NavigateFunction
let search = ''
function Probe() { navigate = useNavigate(); search = useLocation().search; return null }
const page = () => render(<MemoryRouter initialEntries={['/streaming?tab=serials']}><Streaming /><Probe /></MemoryRouter>)
const video = (id: string, blocked: boolean) => ({ id, youtubeVideoId: id, title: id, sourceUrl: '', category: 'other' as const, blocked, createdAt: 1, updatedAt: 1 })

beforeEach(async () => {
  await lib.clearStreamingData()
  useApp.setState({ settings: { ...useApp.getState().settings, streamingEnabled: true } })
  const db = await getDb()
  await db.put('videos', video('first', true)); await db.put('videos', video('second', false))
  await db.put('videoCollections', { id: 'c1', name: 'My show', type: 'serial', items: [{ videoId: 'first' }, { videoId: 'second' }], createdAt: 1, updatedAt: 1 })
})

it('Back closes an open collection instead of leaving Streaming', async () => {
  page()
  fireEvent.click(await screen.findByText('My show'))
  expect(await screen.findByLabelText('Collection name')).toBeTruthy()
  expect(search).toBe('?tab=serials&c=c1')
  act(() => { void navigate(-1) })
  await waitFor(() => expect(screen.queryByLabelText('Collection name')).toBeNull())
  expect(search).toBe('?tab=serials')
})

it('Play all starts at the first video that can play here', async () => {
  const open = vi.spyOn(player, 'openVideo').mockResolvedValue(null)
  window.scrollTo = () => {}
  page()
  fireEvent.click(await screen.findByText('My show'))
  fireEvent.click(await screen.findByRole('button', { name: 'Play all' }))
  expect(open).toHaveBeenCalledWith('second', expect.objectContaining({ autoplay: true, collectionId: 'c1' }))
  open.mockRestore()
})
