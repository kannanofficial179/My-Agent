import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Video } from '@/db/types'
import { Related } from './Related'
import { recentSearches, setSearchKey } from './search'
import { rank, relatedQuery, relatedVideos, sameWork, type Candidate, type Taste } from './upNext'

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
    expect(relatedQuery('Bachelor (2021) Telugu Full Movie | G. V. Prakash Kumar')).toBe('Telugu Full Movie G V Prakash Kumar')
    expect(relatedQuery('Siragadikka Aasai | Episode 12 | Vijay TV')).toContain('Siragadikka')
    expect(relatedQuery('', 'Sony VIZHA')).toBe('Sony VIZHA')
  })

  it('leaves out the current video, asks once a day and does not add to recent searches', async () => {
    const f = net(); vi.stubGlobal('fetch', f); setSearchKey('test-key-not-real')
    expect((await relatedVideos(video)).items.map((r) => [r.id, r.durationSec])).toEqual([['def', 3723]])
    await relatedVideos(video)
    expect(f.mock.calls.filter(([u]) => String(u).includes('/search?'))).toHaveLength(1)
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
    expect(f.mock.calls.filter(([u]) => String(u).includes('/search?'))).toHaveLength(1)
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

const c = (id: string, title: string, o: Partial<Candidate> = {}): Candidate => ({ kind: 'video', id, title, channel: o.channelId ?? id, channelId: id, thumbnail: '', from: 'search', place: 0, views: 1000, durationSec: 7200, ...o })
const nothing: Taste = { done: new Set(), begun: new Set(), words: new Set(), channels: new Set() }
const now = { id: 'now', title: 'Bachelor (2021) Telugu Full Movie | G. V. Prakash Kumar, Divya Bharathi | Intense Drama', durationSec: 9300, categoryId: '1' }

describe('what to watch next', () => {
  it('knows another upload of the same film from a different one', () => {
    expect(sameWork(now.title, 'Bachelor Telugu Full Length HD Movie || G. V. Prakash Kumar || Divya Bharathi || Cinema Theatre')).toBe(true)
    expect(sameWork(now.title, 'Most Eligible Bachelor Telugu Full Movie')).toBe(false)
    expect(sameWork(now.title, 'Bachelor Party Telugu Full Movie | Ajmal')).toBe(false)
    expect(sameWork('KGF Full Movie', 'KGF 2 Full Movie')).toBe(false)
    expect(sameWork('KGF 2 Full Movie', 'KGF 2 (2022) Hindi Full Movie')).toBe(true)
    expect(sameWork('Aasai Episode 12', 'Aasai Episode 13')).toBe(true)
    expect(sameWork(now.title, 'Jail Telugu Full Movie | G. V. Prakash Kumar')).toBe(false)
  })
  it('is not copy after copy of the film playing: one at most, and not among the first', () => {
    const copies = [1, 2, 3, 4].map((n) => c(`copy${n}`, `Bachelor Telugu Full Length HD Movie || G. V. Prakash Kumar || Theatre ${n}`)), films = ['Jail', 'Selfie', 'Darling', 'Sema'].map((n) => c(n, `${n} Telugu Full Movie | G. V. Prakash Kumar`, { place: 20 }))
    const got = rank(now, [...copies, ...films], nothing).map((x) => x.id)
    expect(got.slice(0, 3).some((id) => id.startsWith('copy'))).toBe(false); expect(got.filter((id) => id.startsWith('copy'))).toHaveLength(1); expect(got).toHaveLength(5)
  })
  it('puts the next episode first', () => {
    const got = rank({ id: 'now', title: 'Aasai Serial | Episode 12 | Vijay TV' }, [c('e3', 'Aasai Serial | Episode 3 | Vijay TV'), c('x', 'Another serial | Episode 13', { views: 9e8 }), c('e13', 'Aasai Serial | Episode 13 | Vijay TV', { place: 40 })], nothing)
    expect(got[0].id).toBe('e13'); expect(got.map((x) => x.id)).toContain('e3')
  })
  it('leans to what you watch, leaves out what you finished and what can’t play here', () => {
    const l = [c('plain', 'Village comedy'), c('liked', 'Space rockets explained'), c('done', 'Space story'), c('no', 'Space walk', { embeddable: false })]
    const got = rank({ id: 'now', title: 'Morning news' }, l, { ...nothing, words: new Set(['space', 'rockets']), done: new Set(['done']) }).map((x) => x.id)
    expect(got).toEqual(['liked', 'plain'])
  })
  it('does not let one channel fill the list, and prefers the same language', () => {
    const got = rank(now, [...[1, 2, 3, 4].map((n) => c(`a${n}`, `Telugu Full Movie number${n}`, { channelId: 'A', views: 5e6 })), c('b', 'Telugu Full Movie other', { channelId: 'B' }), c('h', 'Hindi Full Movie another', { channelId: 'H' })], nothing).map((x) => x.id)
    expect(got.indexOf('b')).toBeLessThan(3); expect(got.indexOf('b')).toBeLessThan(got.indexOf('h'))
  })
  it('mixes the search with the channel, your history and what is popular, and still answers when the searches are used up', async () => {
    localStorage.clear(); setSearchKey('test-key-not-real'); let spent = false
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const u = new URL(String(url)), at = u.pathname.split('/').pop(), id = u.searchParams.get('id')
      if (at === 'search') return spent ? new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 }) : json({ items: [{ id: { videoId: 's' }, snippet: { title: 'From search', channelId: 'UCs' } }] })
      if (at === 'playlistItems') { const l = u.searchParams.get('playlistId')!; return json({ items: [{ snippet: { title: `Upload of ${l}`, resourceId: { videoId: l } } }] }) }
      if (u.searchParams.get('chart')) return json({ items: [{ id: 'pop', snippet: { title: 'Popular now', channelId: 'UCp' } }] })
      return json({ items: id!.split(',').filter((x) => x === 'abc' || x === 'old').map((x) => ({ id: x, snippet: { title: x, channelId: x === 'abc' ? 'UCone' : 'UCtwo', categoryId: '1' }, status: { embeddable: true } })) })
    }))
    const saved = [{ ...video, id: 'o', youtubeVideoId: 'old', title: 'Watched before' }], history = [{ videoId: 'o', positionSec: 0, durationSec: 9, lastWatchedAt: 5, completed: true }]
    expect((await relatedVideos(video, { saved, history })).items.map((r) => r.id).sort()).toEqual(['UUone', 'UUtwo', 'pop', 's'])
    localStorage.removeItem('gm-yt-upnext'); spent = true
    expect((await relatedVideos(video, { saved, history })).items.map((r) => r.id).sort()).toEqual(['UUone', 'UUtwo', 'pop'])
    vi.unstubAllGlobals(); localStorage.clear()
  })
})
