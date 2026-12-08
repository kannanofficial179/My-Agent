import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import * as lib from './library'
import * as p from './player'
import { parseStreaming } from './commands'

const ids: string[] = []
beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); localStorage.clear(); await useApp.getState().reload(); p.stop(); ids.length = 0
  for (const id of ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc']) ids.push((await lib.saveResult({ id, title: id })).id)
})

describe('video queue and library', () => {
  it('queues without replacing the current video or duplicating', async () => {
    const [a, b, c] = ids; await p.openVideo(a)
    expect(await p.enqueue(b)).toBe('added'); expect(await p.enqueue(b)).toBe('already'); expect(await p.enqueue(a)).toBe('current')
    await p.enqueue(c, true); expect(p.useVideo.getState().queue).toEqual([a, c, b]); expect(p.useVideo.getState().video?.id).toBe(a)
    p.moveQueued(b, -1); p.removeQueued(a); expect(p.useVideo.getState().queue).toEqual([a, b, c])
    p.clearQueue(); expect(p.useVideo.getState().queue).toEqual([a])
  })
  it('does not call a video finished when the end was reached by dragging', async () => {
    await lib.saveProgress(ids[0], 599, 600, true); expect((await lib.getEntry(ids[0]))?.completed).toBe(false)
    await lib.saveProgress(ids[0], 599, 600); expect((await lib.getEntry(ids[0]))?.completed).toBe(true)
  })
  it('keeps one collection per name', async () => {
    const one = await lib.createCollection('Comedy', 'custom'); expect((await lib.createCollection('comedy', 'custom')).id).toBe(one.id)
  })
  it('understands the spoken requests', () => {
    expect(parseStreaming('create collection Comedy')).toEqual({ action: 'createVideoCollection', params: { name: 'comedy' } })
    expect(parseStreaming('play my watch later')?.action).toBe('playCollection')
    expect(parseStreaming('show recently watched')?.action).toBe('getWatchHistory')
    expect(parseStreaming('search Vijay movie scenes')).toEqual({ action: 'findStreamingVideos', params: { query: 'vijay movie scenes' } })
  })
})
