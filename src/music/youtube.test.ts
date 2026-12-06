import { describe, expect, it } from 'vitest'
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
