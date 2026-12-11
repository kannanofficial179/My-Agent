import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as search from './search'

describe('a YouTube refusal', () => {
  beforeEach(() => localStorage.clear())
  it('is not asked again while it can’t have changed', async () => {
    const net = vi.fn(async () => new Response(JSON.stringify({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }), { status: 429 }))
    vi.stubGlobal('fetch', net)
    search.setSearchKey('test-key-not-real')
    await expect(search.musicVideos('first song')).rejects.toMatchObject({ kind: 'quota' })
    await expect(search.musicVideos('second song')).rejects.toMatchObject({ kind: 'quota' })
    expect(net).toHaveBeenCalledTimes(1)
    // a song you ask for by name is still tried; automatic searches stay paused
    await expect(search.musicVideos('asked by you', { asked: true })).rejects.toMatchObject({ kind: 'quota' })
    expect(net).toHaveBeenCalledTimes(2)
    search.setSearchKey('another-key-0000')
    await expect(search.musicVideos('third song')).rejects.toMatchObject({ kind: 'quota' })
    expect(net).toHaveBeenCalledTimes(3)
    vi.unstubAllGlobals()
  })
})
