import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Playlist, Track } from '@/db/types'
import { useApp } from '@/store/app'
import { featuredFilms, filmAsked, filmsFor, isSaved } from './films'
import { likeTrack } from './like'
import * as lib from './library'
import { findFilms } from './soundtrack'
import { Mixes } from './ui/Collections'
import { SearchView } from './ui/SearchView'
import { useSearch } from './searchState'
import { MovieShelf } from './ui/Home'
import { LikeButton } from './ui/LikeButton'

const film = (page: string, entity: string, o: Partial<Playlist> = {}): Playlist => ({ id: page, name: `${entity} – Original Soundtrack`, trackIds: ['a'], favourite: false, createdAt: 1, updatedAt: 1, kind: 'movie', entity, wiki: page, ...o })
const set = (o: Record<string, unknown>) => useApp.setState((s) => ({ settings: { ...s.settings, ...o } }))
const wiki = (pages: { title: string; description: string }[]) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ query: { pages: pages.map((p, index) => ({ ...p, index })) } }))))
beforeEach(() => set({ agentAutoFetch: false, musicArtwork: false, musicLanguage: 'tamil' }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('the film a search asks for', () => {
  it.each([['leo movie songs', 'leo'], ['Vaaranam Aayiram', 'Vaaranam Aayiram'], ['songs from jailer', 'jailer'], ['vikram 2022', 'vikram 2022']])('%s → %s', (q, want) => expect(filmAsked(q)).toBe(want))
  it.each(['sad songs', 'tamil melody songs', 'anirudh songs', 'anirudh', '', 'latest songs'])('"%s" is not a film', (q) => expect(filmAsked(q)).toBeNull())
})
describe('featured films', () => {
  it('follow the discovery language and leave out films already saved', () => {
    const all = featuredFilms('tamil', [], 50); expect(all.length).toBeGreaterThan(12); expect(all.every((f) => f.language === 'tamil')).toBe(true)
    const have = [film(all[0].page, all[0].title)]; expect(isSaved(all[0], have)).toBe(true); expect(featuredFilms('tamil', have, 50)).toHaveLength(all.length - 1)
    expect(featuredFilms('hindi', [])[0].language).toBe('hindi')
  })
})
describe('finding a film by name', () => {
  const pages = [{ title: 'Alaipayuthey', description: '2000 Indian Tamil-language film by Mani Ratnam' }, { title: 'Kutti Puli', description: '2013 film' }]
  it('accepts a near spelling only when asked to', async () => {
    wiki(pages); expect(await findFilms('alai payuthy')).toEqual([])
    wiki(pages); expect((await findFilms('alai payuthy', { near: true })).map((f) => f.page)).toEqual(['Alaipayuthey'])
  })
  it('falls back to the built-in films when the catalogue misses a spelling', async () => { wiki([]); expect((await filmsFor('vinnaithandi varuvaya')).map((f) => f.page)).toEqual(['Vinnaithaandi Varuvaayaa']) })
  it('does not turn a short name into another film', async () => { wiki(pages); expect(await findFilms('pulu', { near: true })).toEqual([]) })
})
describe('Movies on the home page', () => {
  const show = (p: Playlist[]) => { const open = vi.fn(); render(<MovieShelf playlists={p} tracksOf={() => []} onPlaylist={open} />); return open }
  it('shows only saved films while Web Fetch is off, and nothing when there are none', () => {
    show([]); expect(screen.queryByRole('region', { name: 'Movies' })).toBeNull(); cleanup()
    const open = show([film('Leo', 'Leo')]); expect(screen.queryAllByTestId('film-card')).toHaveLength(0); fireEvent.click(screen.getByRole('button', { name: /^Open Leo/ })); expect(open).toHaveBeenCalledWith('Leo')
  })
  it('offers films to open with Web Fetch on, and says so when one has no song list', async () => {
    set({ agentAutoFetch: true }); vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ parse: { wikitext: '' } }))))
    const open = show([]); const cards = screen.getAllByTestId('film-card'); expect(cards).toHaveLength(12); fireEvent.click(cards[0])
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('No song list was found')); expect(open).not.toHaveBeenCalled()
  })
})
describe('one place for each thing', () => {
  const song = (i: number): Track => ({ id: `h${i}`, kind: 'local', title: `Tune ${i}`, artist: 'Harris Jayaraj', composer: 'Harris Jayaraj', addedAt: i, favourite: true, playCount: 5, lastPlayedAt: i })
  it('the Playlists page does not repeat what Home and Favourites show', () => {
    render(<Mixes tracks={[1, 2, 3].map(song)} playlists={[]} />); expect(screen.getByText('Most played')).toBeTruthy()
    for (const n of ['Recently played', 'Recently added', 'Favourites']) expect(screen.queryByText(n)).toBeNull()
  })
  it('the main search makes a composer’s collection, and stops offering once there is one', async () => {
    for (const i of [1, 2, 3]) await lib.putTrack(song(i))
    const tracks = await lib.listTracks(), open = vi.fn(); useSearch.setState({ query: 'Harris Jayaraj' })
    const view = (playlists: Playlist[]) => <SearchView tracks={tracks} playlists={playlists} loaded onOpenPlaylist={open} renderTracks={() => null} tracksOf={() => []} />
    const { rerender } = render(view([])); fireEvent.click(await screen.findByRole('button', { name: 'Open profile' })); fireEvent.click(screen.getByRole('button', { name: 'Make a collection' }))
    await waitFor(() => expect(open).toHaveBeenCalled()); const made = (await lib.getPlaylist(open.mock.calls[0][0] as string))!; expect(made).toMatchObject({ kind: 'composer', entity: 'Harris Jayaraj' }); expect(made.trackIds).toHaveLength(3)
    rerender(view([made])); fireEvent.click(screen.getByRole('button', { name: /Back to results/ })); fireEvent.click(await screen.findByRole('button', { name: 'Open profile' })); expect(screen.queryByRole('button', { name: 'Make a collection' })).toBeNull()
  })
})
describe('liking', () => {
  const online: Track = { id: 'yt-abc', kind: 'youtube', title: 'Found Song', ytVideoId: 'abc', addedAt: 0, favourite: false, playCount: 0, discovered: true }
  it('saves a song found online, and unliking keeps it in the library', async () => {
    expect((await likeTrack(online))?.favourite).toBe(true); const saved = await lib.getTrack('yt-abc'); expect(saved).toMatchObject({ favourite: true }); expect(saved!.addedAt).toBeGreaterThan(0); expect(saved!.discovered).toBeUndefined()
    expect((await likeTrack(saved!))?.favourite).toBe(false); expect(await lib.getTrack('yt-abc')).toBeTruthy()
  })
  it('has a heart that says what it will do', () => { render(<LikeButton track={{ ...online, favourite: true }} />); expect(screen.getByRole('button', { name: 'Remove Found Song from favourites' }).getAttribute('aria-pressed')).toBe('true') })
})
