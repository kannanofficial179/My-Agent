import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { closeDb } from '@/db/db'
import type { Playlist, Track } from '@/db/types'
import { useApp } from '@/store/app'
import { useRadio } from '../discover'
import * as lib from '../library'
import { usePlayer } from '../player'
import { MusicDock } from '../ui/Dock'
import { useAbout } from '../ui/about/SongInfoSheet'
import { filmProfile, linkFor, personProfile, resolvePerson } from './entities'
import { librarySongs, localInfo, people, playlistOfFilm, songsBy } from './metadata'

// Stand-in records, shaped like Wikidata's.
const item = (id: string) => ({ mainsnak: { datavalue: { value: { id } } } })
const human = (id: string, en: string, jobs: string[], o: { ta?: string; also?: string[]; country?: string; description?: string } = {}) => ({
  id, labels: { en: { value: en }, ...(o.ta ? { ta: { value: o.ta } } : {}) }, aliases: { en: (o.also ?? []).map((value) => ({ value })) }, descriptions: { en: { value: o.description ?? '' } },
  claims: { P31: [item('Q5')], P106: jobs.map(item), P27: [item(o.country ?? 'Q668')] },
})
const ENTITIES: Record<string, object> = {
  Q100: human('Q100', 'Test Composer', ['Q36834'], { ta: 'சோதனை', also: ['Composer T'] }),
  Q101: human('Q101', 'Test Singer', ['Q177220']),
  Q102: human('Q102', 'Ravi', ['Q177220'], { description: 'Indian singer' }),
  Q103: human('Q103', 'Ravi', ['Q177220'], { description: 'Indian playback singer' }),
  Q104: human('Q104', 'Solo Namesake', ['Q177220'], { country: 'Q30', description: 'American singer' }),
  Q200: { id: 'Q200', labels: { en: { value: 'Test Film' }, ta: { value: 'சோதனைப் படம்' } }, claims: { P57: [item('Q300')], P86: [item('Q100')], P577: [{ mainsnak: { datavalue: { value: { time: '+2013-10-11T00:00:00Z' } } } }] } },
  Q105: human('Q105', 'Told Apart', ['Q2526255'], { description: 'Indian playback singer' }),
  Q300: human('Q300', 'Test Director', ['Q2526255']),
  Q36834: { id: 'Q36834', labels: { en: { value: 'composer' } } },
  Q177220: { id: 'Q177220', labels: { en: { value: 'singer' } } },
  Q2526255: { id: 'Q2526255', labels: { en: { value: 'film director' } } },
}
const SEARCH: Record<string, string[]> = { 'Test Composer': ['Q100'], 'சோதனை': ['Q100'], 'Composer T': ['Q100'], 'Test Singer': ['Q101'], Ravi: ['Q102', 'Q103'], 'Solo Namesake': ['Q104'], 'Told Apart': ['Q105'] }
let down = ''
let calls = 0
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

async function net(input: RequestInfo | URL) {
  const u = new URL(String(input), 'http://app'); calls++
  if (down && u.hostname.includes(down)) throw new TypeError('offline')
  const q = u.searchParams
  if (u.hostname === 'www.wikidata.org') {
    if (q.get('action') === 'wbsearchentities') return json({ search: (SEARCH[q.get('search')!] ?? []).map((id) => ({ id })) })
    return json({ entities: Object.fromEntries((q.get('ids') ?? '').split('|').filter((id) => ENTITIES[id]).map((id) => [id, ENTITIES[id]])) })
  }
  if (u.hostname === 'query.wikidata.org') return json({ results: { bindings: [{ title: { value: 'Test Film' }, year: { value: '2013' } }] } })
  if (u.pathname.startsWith('/api/rest_v1/page/summary/')) return json({ type: 'standard', extract: `About ${decodeURIComponent(u.pathname.split('/').pop()!).replace(/_/g, ' ')}.` })
  if (u.hostname === 'en.wikipedia.org') {
    if (q.get('ppprop')) return json({ query: { pages: [{ pageprops: q.get('titles') === 'Test Film' ? { wikibase_item: 'Q200' } : q.get('titles') === 'Ravi (singer)' ? { wikibase_item: 'Q103' } : {} }] } })
    if (q.get('prop') === 'revisions') return json({ query: { pages: [{ title: 'Test Film', revisions: [{ slots: { main: { content: 'Sung by [[Ravi (singer)|Ravi]].' } } }] }] } })
    return json({ query: { pages: [{}] } })
  }
  return json({ configured: false })
}

const track = (id: string, title: string, o: Partial<Track> = {}): Track => ({ id, kind: 'youtube', title, ytVideoId: id, url: `https://www.youtube.com/watch?v=${id}`, addedAt: 1, favourite: false, playCount: 0, ...o })
const film: Playlist = {
  id: 'movie-testfilm', name: 'Test Film – Original Soundtrack', kind: 'movie', entity: 'Test Film', wiki: 'Test Film', composer: 'Test Composer', description: '2013', language: 'tamil',
  trackIds: ['a', 'b'], favourite: false, createdAt: 1, updatedAt: 1,
  expected: [
    { title: 'First Song', singers: 'Test Singer', lyricist: 'Test Lyricist', trackId: 'a' },
    { title: 'Second Song', singers: 'Test Composer', trackId: 'b' },
  ],
}

beforeEach(async () => {
  closeDb(); await new Promise<void>((r) => { const q = indexedDB.deleteDatabase('grandmaster-ai'); q.onsuccess = q.onerror = q.onblocked = () => r() })
  localStorage.clear(); down = ''; calls = 0
  vi.stubGlobal('fetch', vi.fn(net))
  useApp.setState({ settings: { ...useApp.getState().settings, agentAutoFetch: true, musicArtwork: false } })
  useAbout.getState().close()
  await lib.putTrack(track('a', 'First Song | Test Film video', { artist: 'Test Singer', album: 'Test Film' }))
  await lib.putTrack(track('b', 'Second Song', { album: 'Test Film' }))
  await lib.putTrack(track('c', 'Loose upload', { artist: 'Someone' }))
  await lib.putPlaylist(film)
})

describe('song metadata', () => {
  it('splits a credit into people', () => {
    expect(people('A. R. Rahman, Shreya Ghoshal & Naresh Iyer (rap: Blaaze)')).toEqual(['A. R. Rahman', 'Shreya Ghoshal', 'Naresh Iyer'])
    expect(people(undefined)).toEqual([])
  })
  it('keeps each role in its own field and never calls an unstated artist the singer', async () => {
    const a = await localInfo((await lib.getTrack('a'))!)
    expect(a).toMatchObject({ title: 'First Song', movie: 'Test Film', year: 2013, singers: ['Test Singer'], composers: ['Test Composer'], lyricists: ['Test Lyricist'] })
    const c = await localInfo((await lib.getTrack('c'))!)
    expect(c).toMatchObject({ singers: [], composers: [], lyricists: [], artist: 'Someone' })
  })
  it('lists songs by role: composing a song is not singing it, and the reverse', async () => {
    const songs = await librarySongs()
    expect(songsBy(songs, ['Test Composer'], 'composer').map((s) => s.title).sort()).toEqual(['First Song', 'Second Song'])
    expect(songsBy(songs, ['Test Composer'], 'singer').map((s) => s.title)).toEqual(['Second Song'])
    expect(songsBy(songs, ['Test Singer'], 'composer')).toEqual([])
  })
  it('finds the soundtrack playlist you already have', async () => {
    expect(playlistOfFilm(await lib.listPlaylists(), 'Test Film', 'Test Film')?.id).toBe('movie-testfilm')
    expect(playlistOfFilm(await lib.listPlaylists(), 'Test Film', 'Test Film (1980 film)')).toBeUndefined()
  })
})

describe('entity resolver', () => {
  it('gives one profile for Tamil, English and alternate spellings', async () => {
    for (const name of ['Test Composer', 'சோதனை', 'Composer T']) expect(await resolvePerson(name, 'composer')).toEqual({ status: 'found', id: 'Q100' })
  })
  it('asks when two people fit, or when the only match is from elsewhere', async () => {
    const r = await resolvePerson('Ravi', 'singer')
    expect(r.status).toBe('ambiguous')
    expect((await resolvePerson('Solo Namesake', 'singer')).status).toBe('ambiguous')
  })
  it('uses the film’s own link to settle which person is meant', async () => {
    expect(linkFor('[[Ravi (singer)|Ravi]] and [[Other]]', 'Ravi')).toBe('Ravi (singer)')
    expect(linkFor('[[Ravi (singer)|Ravi]] [[Ravi (actor)|Ravi]]', 'Ravi')).toBeUndefined()
    expect(await resolvePerson('Ravi', 'singer', { page: 'Test Film' })).toEqual({ status: 'found', id: 'Q103' })
  })
  it('will not call someone a composer whose recorded work is singing', async () => {
    expect(await resolvePerson('Test Singer', 'composer')).toEqual({ status: 'notFound' })
  })
  it('takes the record’s description when its occupation list is incomplete', async () => {
    expect(await resolvePerson('Told Apart', 'singer')).toEqual({ status: 'found', id: 'Q105' })
    expect(await resolvePerson('Told Apart', 'composer')).toEqual({ status: 'notFound' })
  })
  it('keeps a profile, so it is not fetched again', async () => {
    const p = await personProfile('Q100', 'composer')
    expect(p).toMatchObject({ name: 'Test Composer', tamil: 'சோதனை', roles: ['composer'], works: [{ title: 'Test Film', year: 2013 }], problems: [] })
    const before = calls
    await personProfile('Q100', 'composer')
    expect(calls).toBe(before)
  })
  it('shows what it could get when one service fails, and does not keep the gap', async () => {
    down = 'query.wikidata.org'
    const p = await personProfile('Q100', 'composer')
    expect(p.name).toBe('Test Composer'); expect(p.works).toEqual([]); expect(p.problems).toHaveLength(1)
    down = ''
    expect((await personProfile('Q100', 'composer')).works).toHaveLength(1)
  })
  it('reads a film, and leaves what is missing empty', async () => {
    const f = await filmProfile({ page: 'Test Film' })
    expect(f).toMatchObject({ tamil: 'சோதனைப் படம்', year: 2013, directors: [{ id: 'Q300', name: 'Test Director' }], composers: [{ id: 'Q100', name: 'Test Composer' }], producers: [], cast: [], companies: [] })
  })
  it('asks nothing online while Web Fetch is off', async () => {
    useApp.setState({ settings: { ...useApp.getState().settings, agentAutoFetch: false } })
    await expect(resolvePerson('Test Singer', 'singer')).rejects.toThrow('Web Fetch is off')
    await expect(filmProfile({ page: 'Test Film' })).rejects.toThrow('Web Fetch is off')
    expect(calls).toBe(0)
  })
})

function Where() { const l = useLocation(); return <output data-testid="where">{l.pathname + l.search}</output> }

describe('About this song', () => {
  const open = async () => {
    const t = (await lib.getTrack('a'))!
    usePlayer.setState({ queue: [t], index: 0, fullscreen: true, queueOpen: false })
    render(<MemoryRouter><MusicDock /><Where /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'More options' }))
    const items = screen.getAllByRole('menuitem')
    expect(items.map((i) => i.textContent)).toEqual(['Watch video', 'More like this', 'About this song'])
    fireEvent.click(items[2])
    return await screen.findByTestId('song-info')
  }

  it('walks from the menu to a profile, back, to the film and its playlist', async () => {
    const info = await open()
    expect(within(info).getByRole('heading', { name: 'First Song' })).toBeInTheDocument()
    await within(info).findByRole('button', { name: 'Test Director, director' })

    fireEvent.click(within(info).getByRole('button', { name: 'Test Singer, singer' }))
    const singer = await screen.findByTestId('artist-profile')
    await within(singer).findByText('Songs in Hobbay as singer')
    expect(await within(singer).findByRole('button', { name: 'Play First Song' })).toBeInTheDocument()
    expect(within(singer).queryByRole('button', { name: 'Play Second Song' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(screen.queryByTestId('artist-profile')).toBeNull())

    fireEvent.click(within(info).getByRole('button', { name: 'Test Composer, composer' }))
    const composer = await screen.findByTestId('artist-profile')
    expect(await within(composer).findByText('No verified biography found.')).toBeInTheDocument()  // missing is said, not invented
    expect(within(composer).getByRole('button', { name: 'Play Second Song' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('artist-profile')).toBeNull())
    expect(usePlayer.getState().fullscreen).toBe(true)                            // Escape stepped back, nothing else

    fireEvent.click(within(info).getByRole('button', { name: 'Test Film, movie' }))
    const movie = await screen.findByTestId('movie-profile')
    expect(await within(movie).findByText('About Test Film.')).toBeInTheDocument()

    const play = vi.spyOn(usePlayer.getState(), 'playTracks').mockResolvedValue(undefined as never)
    fireEvent.click(within(movie).getByRole('button', { name: 'Play Second Song' }))
    expect(play).toHaveBeenCalled()
    play.mockRestore()

    fireEvent.click(within(movie).getByRole('button', { name: /Open soundtrack playlist/ }))
    expect(screen.getByTestId('where')).toHaveTextContent('/music?open=movie-testfilm')
    expect(useAbout.getState().track).toBeNull()
    expect(await lib.listPlaylists()).toHaveLength(1)                             // nothing duplicated
  })

  it('opens low, follows the finger, and shrinks in the same swipe that scrolls back to the top', async () => {
    await open()
    const sheet = screen.getByRole('dialog', { name: 'About this song' })
    const body = sheet.querySelector('[data-scroll]') as HTMLElement
    const at = (clientY: number) => ({ touches: [{ clientX: 0, clientY }] })
    const rest = () => act(() => new Promise<void>((r) => setTimeout(r, 1100)))       // let the glide finish
    const swipe = (...ys: number[]) => { fireEvent.touchStart(body, at(ys[0])); for (const y of ys.slice(1)) fireEvent.touchMove(body, at(y)); fireEvent.touchEnd(body, { changedTouches: [{ clientY: ys[ys.length - 1] }] }) }
    expect(sheet).toHaveAttribute('data-size', 'low')
    await rest()
    swipe(500, 440, 200)
    expect(sheet).toHaveAttribute('data-size', 'full')
    await rest()
    // scrolled down inside: swiping down only scrolls...
    body.scrollTop = 300
    swipe(200, 260, 320)
    expect(sheet).toHaveAttribute('data-size', 'full')
    // ...until the text reaches its top mid-swipe, when the sheet comes down with the finger
    fireEvent.touchStart(body, at(100)); fireEvent.touchMove(body, at(160))
    body.scrollTop = 0
    fireEvent.touchMove(body, at(200)); fireEvent.touchMove(body, at(300)); fireEvent.touchEnd(body, { changedTouches: [{ clientY: 300 }] })
    expect(sheet).toHaveAttribute('data-size', 'low')
    await rest()
    swipe(100, 160, 260)
    expect(useAbout.getState().track).toBeNull()
  }, 15_000)

  it('still shows the device’s own facts when the services can’t be reached', async () => {
    down = 'wiki'
    const info = await open()
    expect(within(info).getByRole('button', { name: 'Test Singer, singer' })).toBeInTheDocument()
    expect(await within(info).findByText(/couldn’t reach/)).toBeInTheDocument()
  })

  it('shows the video’s full screen button only after a tap, then hides it', async () => {
    const t = (await lib.getTrack('a'))!
    usePlayer.setState({ queue: [t], index: 0, fullscreen: true, queueOpen: false, showVideo: true, status: 'playing', videoLive: true, needsTap: false })
    render(<MemoryRouter><MusicDock /></MemoryRouter>)
    const video = await screen.findByRole('button', { name: 'Show video controls' })
    expect(screen.queryByRole('button', { name: 'Full screen video' })).toBeNull()
    fireEvent.click(video)
    expect(screen.getByRole('button', { name: 'Full screen video' })).toBeInTheDocument()
    expect(usePlayer.getState().status).toBe('playing')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Full screen video' })).toBeNull(), { timeout: 3500 })
    usePlayer.setState({ showVideo: false })
  })

  it('keeps the picture through a short re-buffer, and covers it when paused or stuck', async () => {
    const t = (await lib.getTrack('a'))!
    usePlayer.setState({ queue: [t], index: 0, fullscreen: true, queueOpen: false, showVideo: true, status: 'playing', videoLive: true, needsTap: false })
    render(<MemoryRouter><MusicDock /></MemoryRouter>)
    await screen.findByRole('button', { name: 'Show video controls' })
    act(() => usePlayer.setState({ status: 'loading', videoLive: false }))
    expect(screen.getByRole('button', { name: 'Show video controls' })).toBeInTheDocument()            // last frame stays up
    await screen.findByRole('button', { name: 'Play or pause' }, { timeout: 2500 })                    // still loading: covered
    act(() => usePlayer.setState({ status: 'playing', videoLive: true }))
    expect(screen.getByRole('button', { name: 'Show video controls' })).toBeInTheDocument()
    act(() => usePlayer.setState({ status: 'paused', videoLive: false }))
    expect(screen.getByRole('button', { name: 'Play or pause' })).toBeInTheDocument()                  // paused: covered at once
    act(() => usePlayer.setState({ showVideo: false, status: 'idle' }))
  })

  it('keeps status sentences off the player screen', async () => {
    const t = (await lib.getTrack('a'))!
    usePlayer.setState({ queue: [t], index: 0, queueId: 7, fullscreen: true, queueOpen: false, error: null, notice: 'Back online — resuming the stream.' })
    useRadio.setState({ radio: { queueId: 7, name: 'Test Composer Radio', found: 38, target: 20, preparing: false } as never })
    render(<MemoryRouter><MusicDock /></MemoryRouter>)
    await screen.findByRole('button', { name: 'More options' })
    expect(screen.queryByText(/Radio|matches found|resuming the stream/)).toBeNull()
    useRadio.setState({ radio: null }); usePlayer.setState({ notice: null })
  })

  it('leaves the queue button working on its own', async () => {
    const t = (await lib.getTrack('a'))!
    usePlayer.setState({ queue: [t], index: 0, fullscreen: true, queueOpen: false })
    render(<MemoryRouter><MusicDock /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Open queue' }))
    expect(await screen.findByRole('dialog', { name: 'Queue' })).toBeInTheDocument()
  })
})
