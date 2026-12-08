import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { clearStreamingData, listCollections, savePlaylist } from './library'
import { playlistVideos, setSearchKey } from './search'

/** A 430-video playlist served 50 at a time, with one private entry and one that refuses embedding. */
function fakeApi() {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const u = new URL(input)
    if (u.pathname.endsWith('/videos')) return new Response(JSON.stringify({ items: u.searchParams.get('id')!.split(',').map((id) => ({ id, contentDetails: { duration: 'PT20M' }, status: { embeddable: id !== 'v7' } })) }))
    const from = Number(u.searchParams.get('pageToken') ?? 0)
    const items = Array.from({ length: Math.min(50, 430 - from) }, (_, i) => ({ snippet: { title: from + i === 3 ? 'Private video' : `Episode ${from + i + 1}`, resourceId: { videoId: `v${from + i}` } } }))
    return new Response(JSON.stringify({ items, nextPageToken: from + 50 < 430 ? String(from + 50) : undefined }))
  }))
}

describe('long playlists', () => {
  beforeEach(async () => { await closeDb(); await clearStreamingData(); setSearchKey('k'); fakeApi() })
  it('reads every video, counts private ones and marks blocked ones; saving again updates the same playlist', async () => {
    const list = await playlistVideos('PL1')
    expect(list).toMatchObject({ unavailable: 1, more: false }); expect(list.videos).toHaveLength(429)
    const first = await savePlaylist('PL1', 'Serial', list.videos)
    expect(first).toMatchObject({ total: 429, added: 429, blocked: 1 })
    const again = await savePlaylist('PL1', 'Serial', list.videos)
    expect(again.added).toBe(0); expect(await listCollections()).toHaveLength(1); expect(again.collection.items).toHaveLength(429)
  })
})
