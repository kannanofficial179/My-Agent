import { describe, expect, it, vi } from 'vitest'
import type { Playlist } from '@/db/types'
import * as lib from './library'
import { posterIn, posterMap, postersSaved, savePosters, savedCopy } from './posters'

const film = (name: string, url: string | undefined, songs: string[], extra: Partial<Playlist> = {}): Playlist => ({ id: name + url, name, kind: 'movie', entity: name, trackIds: songs, favourite: false, createdAt: 1, updatedAt: 1, expected: songs.map((id) => ({ title: id, trackId: id })), ...(url ? { art: { url, source: 's', license: 'TMDB', provider: 'tmdb' as const } } : {}), ...extra })

describe('song posters', () => {
  it('gives every song of a film that film’s poster', () => {
    const m = posterMap([film('Puli', '/puli.jpg', ['a', 'b'])])
    expect(posterIn(m, { id: 'a' })).toBe('/puli.jpg')
    expect(posterIn(m, { id: 'b' })).toBe('/puli.jpg')
    expect(posterIn(m, { id: 'saved-elsewhere', album: 'Puli' })).toBe('/puli.jpg')
    expect(posterIn(m, { id: 'x', album: 'Kutti Puli' })).toBeUndefined()
  })
  it('reaches songs listed in a composer’s collection, or named in the upload’s title', () => {
    const composer: Playlist = { id: 'c', name: 'c', kind: 'composer', entity: 'Santhosh', trackIds: ['q'], favourite: false, createdAt: 1, updatedAt: 1, expected: [{ title: 'Azhagiya', trackId: 'q', movie: 'Bairavaa' }] }
    const m = posterMap([film('Bairavaa', '/b.jpg', []), film('Bairavaa', undefined, []), composer])
    expect(posterIn(m, { id: 'q' })).toBe('/b.jpg')
    expect(posterIn(m, { id: 'n', title: 'Bairavaa Video Songs | Azhagiya Soodana Poovey' })).toBe('/b.jpg')
    expect(posterIn(m, { id: 'n', title: 'Azhagiya_FULL VIDEO_Bairavaa_HD' })).toBe('/b.jpg')
    expect(posterIn(m, { id: 'n', album: 'Venkatesh Studios', title: 'Azhagiya | Bairavaa' })).toBe('/b.jpg')
    expect(posterIn(m, { id: 'n', title: 'Some Other Song | Bairavan' })).toBeUndefined()
  })
  it('keeps a file’s own cover, and ignores songs you added to a film playlist yourself', () => {
    const m = posterMap([film('Puli', '/puli.jpg', ['a'], { trackIds: ['a', 'mine'] })])
    expect(posterIn(m, { id: 'a', artwork: 'data:own' })).toBeUndefined()
    expect(posterIn(m, { id: 'mine' })).toBeUndefined()
  })
  it('does not guess between two films of one name, and has nothing without a poster', () => {
    const m = posterMap([film('Puli', '/new.jpg', ['a']), film('Puli', '/old.jpg', ['b'])])
    expect(posterIn(m, { id: 'a' })).toBe('/new.jpg')
    expect(posterIn(m, { id: 'z', album: 'Puli' })).toBeUndefined()
    expect(posterIn(posterMap([film('Gypsy', undefined, ['g'])]), { id: 'g', album: 'Gypsy' })).toBeUndefined()
  })
})

describe('saved poster pictures', () => {
  it('saves each cover once without an offline worker, and reads it back', async () => {
    const box = new Map<string, Response>()
    vi.stubGlobal('caches', { open: async () => ({ match: async (u: string) => box.get(u)?.clone(), put: async (u: string, r: Response) => { box.set(u, r) } }) })
    const net = vi.fn(async () => new Response('picture', { headers: { 'content-type': 'image/jpeg' } }))
    vi.stubGlobal('fetch', net)
    URL.createObjectURL = vi.fn(() => 'blob:saved')
    await lib.putPlaylist(film('Kaththi', 'https://upload.wikimedia.org/k.jpg', ['k']))

    await savePosters()
    expect(await postersSaved()).toEqual({ saved: 1, total: 1 })
    await savePosters()
    expect(net).toHaveBeenCalledTimes(1)
    expect(await savedCopy('https://upload.wikimedia.org/k.jpg')).toBe('blob:saved')
    vi.unstubAllGlobals()
  })
})
