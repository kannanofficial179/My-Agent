import { describe, expect, it } from 'vitest'
import type { Playlist, Track } from '@/db/types'
import { nameFit, normalizeQuery, parseIntent, searchLibrary, suggest } from './universalSearch'

const t = (id: string, title: string, o: Partial<Track> = {}): Track => ({ id, kind: 'youtube', title, addedAt: 1, favourite: false, playCount: 0, ...o })
const pl = (id: string, name: string, o: Partial<Playlist> = {}): Playlist => ({ id, name, trackIds: [], favourite: false, createdAt: 1, updatedAt: 1, ...o })

const tracks = [
  t('1', 'Yaanji', { artist: 'Shreya Ghoshal', composer: 'Harris Jayaraj', album: 'Vikram Vedha', language: 'tamil' }),
  t('2', 'Vaaranam Aayiram', { artist: 'Harris Jayaraj', composer: 'Harris Jayaraj', album: 'Vaaranam Aayiram' }),
  t('3', 'Munbe Vaa', { artist: 'Shreya Ghoshal, Naresh Iyer', composer: 'A. R. Rahman', album: 'Sillunu Oru Kadhal', playCount: 4 }),
  t('4', 'Hukum', { artist: 'Anirudh Ravichander', composer: 'Anirudh Ravichander' }),
  t('5', 'Kanneer Sogam', { tags: ['sad'], language: 'tamil' }),
  t('6', 'Tum Hi Ho', { artist: 'Arijit Singh', language: 'hindi', tags: ['romantic'] }),
  t('7', 'Yaanji', { artist: 'Shreya Ghoshal', composer: 'Harris Jayaraj', album: 'Vikram Vedha' }),   // saved twice
]
const lists = [
  pl('m1', '96 Soundtrack', { kind: 'movie', entity: '96', composer: 'Govind Vasantha', expected: [{ title: 'Kaathalae Kaathalae', singers: 'Chinmayi', trackId: undefined, status: 'SOURCE_NOT_FOUND' }] }),
  pl('m2', 'Vinnaithaandi Varuvaayaa', { kind: 'movie', entity: 'Vinnaithaandi Varuvaayaa', composer: 'A. R. Rahman' }),
  pl('p1', 'Late night drive'),
]

describe('universal music search', () => {
  it('understands an artist name and role', () => {
    const r = searchLibrary('Shreya Ghoshal songs', tracks, lists)
    expect(r.top?.type).toBe('artist')
    expect(r.artists[0].name).toBe('Shreya Ghoshal')
    expect(r.artists[0].roles).toEqual(['singer'])
    expect(r.songs.map((s) => s.title)).toContain('Munbe Vaa')
  })
  it('a composer is not labelled a singer of songs they only composed', () => {
    const r = searchLibrary('A. R. Rahman albums', tracks, lists)
    const a = r.artists.find((x) => x.name.includes('Rahman'))!
    expect(a.roles).toEqual(['composer'])
    expect(r.albums.map((x) => x.name)).toContain('Sillunu Oru Kadhal')
  })
  it('Harris Jayaraj is both composer and singer here, and one profile', () => {
    const r = searchLibrary('harris jayaraj', tracks, lists)
    expect(r.artists.filter((a) => a.name === 'Harris Jayaraj')).toHaveLength(1)
    expect(r.artists[0].roles.sort()).toEqual(['composer', 'singer'])
  })
  it('finds an exact song first and removes the duplicate copy', () => {
    const r = searchLibrary('Yaanji', tracks, lists)
    expect(r.top?.type).toBe('song')
    expect(r.songs.filter((s) => s.title === 'Yaanji')).toHaveLength(1)
  })
  it('tolerates spelling and Thanglish', () => {
    expect(searchLibrary('shreya goshal', tracks, lists).artists[0]?.name).toBe('Shreya Ghoshal')
    expect(searchLibrary('anirud songs', tracks, lists).artists[0]?.name).toContain('Anirudh')
    expect(searchLibrary('varanam ayiram', tracks, lists).songs[0]?.title).toBe('Vaaranam Aayiram')
  })
  it('opens a film as a soundtrack, by number or name', () => {
    expect(searchLibrary('96 movie songs', tracks, lists).top).toMatchObject({ type: 'soundtrack', playlist: { id: 'm1' } })
    expect(searchLibrary('vinnaithandi varuvaya', tracks, lists).soundtracks[0]?.id).toBe('m2')
  })
  it('lists soundtrack songs with nothing to play as metadata only, never playable', () => {
    const r = searchLibrary('Kaathalae Kaathalae', tracks, lists)
    expect(r.more[0]).toMatchObject({ title: 'Kaathalae Kaathalae', availability: 'metadata' })
    expect(r.songs).toHaveLength(0)
  })
  it('answers a mood and language request from real evidence only', () => {
    expect(searchLibrary('sad songs', tracks, lists).songs.map((s) => s.title)).toEqual(['Kanneer Sogam'])
    expect(searchLibrary('Hindi romantic songs', tracks, lists).songs.map((s) => s.title)).toEqual(['Tum Hi Ho'])
  })
  it('understands other ways of asking for a mood, and asking for everything', () => {
    expect(searchLibrary('sad song', tracks, lists).songs.map((s) => s.title)).toEqual(['Kanneer Sogam'])
    expect(searchLibrary('sad tamil songs', tracks, lists).songs.map((s) => s.title)).toEqual(['Kanneer Sogam'])
    expect(searchLibrary('love failure songs', tracks, lists).songs.map((s) => s.title)).toEqual(['Kanneer Sogam'])
    expect(parseIntent('long drive songs').mood).toBe('travel')
    expect(searchLibrary('latest songs', tracks, lists).songs.length).toBeGreaterThan(4)
  })
  it('offers the nearest mood when nothing matches the mood itself', () => {
    const only = [t('n', 'Soft Melody', {})]
    expect(searchLibrary('sad songs', only, []).songs).toMatchObject([{ title: 'Soft Melody', why: 'close to this mood' }])
  })
  it('does not invent: an unknown query is empty, and a known artist with no songs has none', () => {
    expect(searchLibrary('zzqxv', tracks, lists).total).toBe(0)
    const r = searchLibrary('Sid Sriram', tracks, lists)
    expect(r.artists[0]).toMatchObject({ name: 'Sid Sriram', roles: ['singer'], songs: [] })
    expect(r.songs).toHaveLength(0)
  })
  it('reads Tamil script', () => {
    expect(normalizeQuery('அனிருத் பாடல்கள்')).toContain('anirudh')
    expect(searchLibrary('அனிருத் பாடல்கள்', tracks, lists).artists[0]?.name).toContain('Anirudh')
  })
  it('detects intent pieces', () => {
    const i = parseIntent('Tamil melody songs'); expect(i).toMatchObject({ language: 'tamil', mood: 'melody', kind: 'browse' })
    expect(parseIntent('   ').kind).toBe('empty')
  })
  it('suggests from the library while typing', () => {
    expect(suggest('shre', tracks, lists)).toContain('Shreya Ghoshal')
    expect(suggest('a', tracks, lists)).toEqual([])
  })
  it('finds a saved song while its name is still being typed', () => {
    const saved = [t('k', 'Kannaana Kanney', { artist: 'Sid Sriram' }), t('m', 'Munbe Vaa')]
    expect(searchLibrary('kann', saved, []).songs.map((s) => s.title)).toEqual(['Kannaana Kanney'])
    expect(searchLibrary('kanx', saved, []).songs).toEqual([])
  })
  it('nameFit ranks the full name above a part', () => { expect(nameFit(['rahman'], 'A. R. Rahman')).toBeGreaterThan(0); expect(nameFit(['x'], 'A. R. Rahman')).toBe(0) })
})
