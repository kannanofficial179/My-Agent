import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb, getDb } from '@/db/db'
import type { Video } from '@/db/types'
import { useVideo, type VideoStatus } from '@/streaming/player'
import { flushActivity, listActivity, startActivityTracking } from './activity'

const video: Video = { id: 'v', youtubeVideoId: 'abc', title: 'Film', sourceUrl: '', category: 'movie', createdAt: 1, updatedAt: 1 }
let now = 1_000_000
const to = (status: VideoStatus, afterMs = 0) => { now += afterMs; useVideo.setState({ status, video }) }

describe('watch time counts only real playback', () => {
  beforeEach(async () => { await closeDb(); await (await getDb()).clear('activity'); vi.spyOn(Date, 'now').mockImplementation(() => now); useVideo.setState({ status: 'idle', video: null }); startActivityTracking() })
  afterEach(() => vi.restoreAllMocks())
  it('ignores pauses and buffering, and seeking adds nothing', async () => {
    to('playing'); to('buffering', 30_000); to('playing', 20_000); useVideo.setState({ position: 500 }); to('paused', 10_000); to('paused', 60_000); await flushActivity()
    const [day] = await listActivity()
    expect(day.movie).toBe(40_000); expect(day.music).toBe(0); expect(day.items.v.ms).toBe(40_000)
  })
  it('does not count a night the device spent asleep', async () => { to('playing'); to('paused', 8 * 3600_000); const [day] = await listActivity(); expect(day.movie).toBe(90_000) })
})
