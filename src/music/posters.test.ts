import { describe, expect, it } from 'vitest'
import type { Playlist } from '@/db/types'
import { posterIn, posterMap } from './posters'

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
