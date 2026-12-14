import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Video } from '@/db/types'
import { Related } from './Related'
import { recentSearches, relatedQuery, relatedVideos, setSearchKey } from './search'

const video: Video = { id: 'v', youtubeVideoId: 'abc', title: 'Bachelor | Full Movie | GV Prakash Kumar, Divyabharathi', channel: 'Sony VIZHA', sourceUrl: '', category: 'movie', createdAt: 1, updatedAt: 1 }
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const net = () => vi.fn(async (url: string | URL | Request) => String(url).includes('/search?')
  ? json({ items: [{ id: { videoId: 'abc' }, snippet: { title: 'The same one' } }, { id: { videoId: 'def' }, snippet: { title: 'Another film', channelTitle: 'A channel' } }] })
  : json({ items: [{ id: 'def', contentDetails: { duration: 'PT1H2M3S' }, status: { embeddable: true } }] }))

describe('related videos', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it('looks past the video’s own name when the title has several parts', () => {
    expect(relatedQuery(video.title)).toBe('Full Movie GV Prakash Kumar Divyabharathi')
    expect(relatedQuery('Vaathi Coming (Official Video)', 'x')).toBe('Vaathi Coming')
    expect(relatedQuery('', 'Sony VIZHA')).toBe('Sony VIZHA')
  })

  it('leaves out the current video, asks once a day and does not add to recent searches', async () => {
    const f = net(); vi.stubGlobal('fetch', f); setSearchKey('test-key-not-real')
    expect((await relatedVideos(video)).items.map((r) => [r.id, r.durationSec])).toEqual([['def', 3723]])
    await relatedVideos(video)
    expect(f).toHaveBeenCalledTimes(2)   // one search and one details call
    expect(recentSearches()).toEqual([])
  })

  it('shows what was found', async () => {
    vi.stubGlobal('fetch', net()); setSearchKey('test-key-not-real')
    render(<MemoryRouter><Related video={video} saved={[video]} /></MemoryRouter>)
    expect(await screen.findByText('Another film', {}, { timeout: 3000 })).toBeTruthy()
    expect(screen.getByText('1:02:03')).toBeTruthy()
  })

  it('shows a few, and Load more shows the rest before asking for another page', async () => {
    const ids = Array.from({ length: 8 }, (_, i) => `id${i}`)
    const f = vi.fn(async (url: string | URL | Request) => {
      const u = new URL(String(url))
      if (!u.pathname.endsWith('/search')) return json({ items: [] })
      return u.searchParams.get('pageToken') ? json({ items: [{ id: { videoId: 'z' }, snippet: { title: 'From page two' } }] }) : json({ nextPageToken: 'p2', items: ids.map((videoId) => ({ id: { videoId }, snippet: { title: `Film ${videoId}` } })) })
    })
    vi.stubGlobal('fetch', f); setSearchKey('test-key-not-real')
    render(<MemoryRouter><Related video={video} saved={[]} /></MemoryRouter>)
    await screen.findByText('Film id0', {}, { timeout: 3000 })
    expect(screen.queryByText('Film id7')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(screen.getByText('Film id7')).toBeTruthy()
    expect(f).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('From page two')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('without a key offers saved videos and says why', () => {
    render(<MemoryRouter><Related video={video} saved={[video, { ...video, id: 'w', youtubeVideoId: 'zzz', title: 'Saved film' }]} /></MemoryRouter>)
    expect(screen.getByText('Saved film')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Settings/ })).toBeTruthy()
  })
})
