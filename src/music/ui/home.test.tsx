import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Track } from '@/db/types'
import { MusicHome, sortTracks } from './Home'
afterEach(cleanup)
const song = (i: number, o: Partial<Track> = {}): Track => ({ id: `t${i}`, kind: 'local', title: `Tune ${String(i).padStart(2, '0')}`, artist: `Artist ${90 - i}`, addedAt: i, favourite: i === 1, playCount: i % 5, lastPlayedAt: i % 5 ? i : undefined, ...o })
const tracks = Array.from({ length: 60 }, (_, i) => song(i))
const show = (l = tracks) => { const on = { playAll: vi.fn(), onTab: vi.fn(), onPlaylist: vi.fn() }; render(<MusicHome tracks={l} playlists={[]} tracksOf={() => []} {...on} renderTracks={(x) => <ul data-testid="songs">{x.map((t) => <li key={t.id}>{t.title}</li>)}</ul>} />); return on }
it('shows shortcuts in full rows, the shelves, and 40 songs until you ask for all', () => {
  const on = show(); const quick = within(screen.getByTestId('music-shortcuts')).getAllByRole('button'); expect(quick.length % 2).toBe(0); expect(quick[0].textContent).toBe('Favourites1 song')
  for (const n of ['Recently played', 'Recently added', 'Songs']) expect(screen.getByRole('region', { name: n })).toBeTruthy()
  expect(screen.getByTestId('songs').children).toHaveLength(40); fireEvent.click(screen.getByRole('button', { name: 'Show all 60 songs' })); expect(screen.getByTestId('songs').children).toHaveLength(60)
  fireEvent.click(quick[0]); expect(on.onTab).toHaveBeenCalledWith('favourites')
})
it('plays the songs in the order they are shown', () => {
  const on = show(); fireEvent.change(screen.getByLabelText('Sort songs'), { target: { value: 'title' } }); expect(screen.getByTestId('songs').firstChild!.textContent).toBe('Tune 00')
  fireEvent.click(screen.getByRole('button', { name: 'Play all' })); expect(on.playAll.mock.calls[0][0]).toBe(false); expect(on.playAll.mock.calls[0][1][0].id).toBe('t0'); expect(on.playAll.mock.calls[0][1]).toHaveLength(60)
})
it('leaves out what is empty for a new library, and sorts songs without an artist last', () => {
  show([song(0)]); expect(screen.queryByRole('region', { name: 'Recently played' })).toBeNull(); expect(screen.queryByRole('region', { name: 'Your playlists' })).toBeNull()
  expect(sortTracks([song(1, { artist: undefined }), song(2)], 'artist').map((t) => t.id)).toEqual(['t2', 't1'])
})
