import { beforeEach, expect, it, vi } from 'vitest'
import type { Video } from '@/db/types'
const V = ['a', 'b', 'c'].map((id): Video => ({ id, youtubeVideoId: `yt-${id}`, title: `Tamil song ${id}`, sourceUrl: '', createdAt: 1, updatedAt: 1 }) as unknown as Video)
vi.mock('./library', async (o) => ({ ...(await o<typeof import('./library')>()), listVideos: vi.fn(async () => V), getVideo: vi.fn(async (id: string) => V.find((v) => v.id === id)), getEntry: vi.fn(async () => undefined), listHistory: vi.fn(async () => []) }))
import { goTo } from './neighbours'
import { openVideo, stop, useVideo } from './player'
const id = () => useVideo.getState().video?.id
beforeEach(() => stop())
it('goes on to what fits, back the way you came, and to the start of the first', async () => {
  await openVideo('a'); expect(await goTo(1)).toBe(true); const second = id()!; expect(second).not.toBe('a')
  await goTo(1); expect(new Set(['a', second, id()]).size).toBe(3)                  // not back and forth between two
  await goTo(-1); expect(id()).toBe(second); await goTo(-1); expect(id()).toBe('a'); expect(useVideo.getState().past).toEqual([])
  useVideo.setState({ position: 50 }); await goTo(-1); expect(id()).toBe('a'); expect(useVideo.getState().position).toBe(0)
})
it('moves along the queue first', async () => { await openVideo('b', { queue: ['c', 'b', 'a'] }); await goTo(1); expect(id()).toBe('a'); await goTo(-1); await goTo(-1); expect(id()).toBe('c'); await goTo(-1); expect(id()).toBe('c') })
it('does nothing when nothing is open', async () => { expect(await goTo(1)).toBe(false) })
