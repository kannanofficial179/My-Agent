import { describe, expect, it, vi } from 'vitest'
import { parseYouTubeUrl, youtubeErrorMessage } from './youtube'

const ID = 'dQw4w9WgXcQ'
describe('YouTube link validation', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`], [`youtube.com/watch?v=${ID}`], [`https://youtu.be/${ID}`], [`https://m.youtube.com/watch?v=${ID}&feature=share`],
    [`https://music.youtube.com/watch?v=${ID}`], [`https://www.youtube.com/shorts/${ID}`], [`https://www.youtube.com/embed/${ID}`], [`https://www.youtube-nocookie.com/embed/${ID}`], [`https://www.youtube.com/live/${ID}`],
  ])('accepts %s', (u) => { const r = parseYouTubeUrl(u); expect(r.ok && r.ref.videoId).toBe(ID); expect(r.ok && r.ref.kind).toBe('video') })

  it('extracts playlist ids and keeps the original reference', () => {
    const p = parseYouTubeUrl('https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf')
    expect(p.ok && p.ref).toMatchObject({ kind: 'playlist', listId: 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf' })
    const v = parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf`)
    expect(v.ok && v.ref).toMatchObject({ videoId: ID, listId: 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf' })
  })
  it('reads start times', () => {
    expect(parseYouTubeUrl(`https://youtu.be/${ID}?t=90`).ok && (parseYouTubeUrl(`https://youtu.be/${ID}?t=90`) as { ref: { start: number } }).ref.start).toBe(90)
    const r = parseYouTubeUrl(`https://youtu.be/${ID}?t=1m30s`); expect(r.ok && r.ref.start).toBe(90)
  })
  it('drops auto-generated mix playlists (cannot be embedded)', () => { const r = parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&list=RDdQw4w9WgXcQ`); expect(r.ok && r.ref.listId).toBeUndefined() })
  it.each([[''], ['hello world'], ['https://example.com/watch?v=dQw4w9WgXcQ'], ['https://evil.com/?u=youtube.com/watch?v=dQw4w9WgXcQ'], ['https://youtube.com.evil.io/watch?v=dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?v=short'], ['https://www.youtube.com/watch'], ['javascript:alert(1)'], ['ftp://youtube.com/watch?v=dQw4w9WgXcQ'], ['https://www.youtube.com/channel/UC123']])('rejects %j', (u) => { expect(parseYouTubeUrl(u).ok).toBe(false) })
  it('explains embedding restrictions honestly', () => {
    expect(youtubeErrorMessage(101)).toMatch(/does not allow it/); expect(youtubeErrorMessage(150)).toBe(youtubeErrorMessage(101)); expect(youtubeErrorMessage(100)).toMatch(/removed or is private/)
  })
})

import { cleanArtist, cleanTitle, extractLinks, fetchLinkMeta } from './youtube'
describe('bulk links and automatic names', () => {
  it('finds every link in pasted text, in any separator', () => {
    const text = 'https://youtu.be/dQw4w9WgXcQ\nhttps://www.youtube.com/watch?v=9bZkp7q19f0, music.youtube.com/watch?v=kJQP7kiw5Fk  hello world'
    expect(extractLinks(text)).toHaveLength(3)
  })
  it('cleans titles and artists', () => {
    expect(cleanArtist('Adele - Topic')).toBe('Adele'); expect(cleanArtist('ArtistVEVO')).toBe('Artist')
    expect(cleanTitle('Adele - Hello (Official Video)', 'Adele')).toBe('Hello')
  })
  it('reads the song name from the lookup and returns null on failure', async () => {
    const ref = { kind: 'video' as const, videoId: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ title: 'Song (Official Video)', author_name: 'Band - Topic' })))
    expect(await fetchLinkMeta(ref)).toEqual({ title: 'Song', artist: 'Band' })
    f.mockRejectedValueOnce(new Error('offline')); expect(await fetchLinkMeta(ref)).toBeNull()
    f.mockRestore()
  })
})

describe('playlist and mix links', () => {
  it('accepts a pure playlist link, including an auto-generated mix, as a playlist to expand', () => {
    const r = parseYouTubeUrl('https://youtube.com/playlist?list=RDPxeWnxEK_Ok&playnext=1&si=HlxymB7zjKVScO_J')
    expect(r.ok && r.ref).toMatchObject({ kind: 'playlist', listId: 'RDPxeWnxEK_Ok' })
  })
  it('a single video that merely belongs to a mix stays a single song', () => {
    const r = parseYouTubeUrl('https://www.youtube.com/watch?v=PxeWnxEK_Ok&list=RDPxeWnxEK_Ok'); expect(r.ok && r.ref).toMatchObject({ kind: 'video', videoId: 'PxeWnxEK_Ok' })
  })
})
