import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Track } from '@/db/types'
import { musicSearchFlow } from './musicSearchFlow'
import { useSearch } from '@/music/searchState'

const t = (id: string, title: string): Track => ({ id, kind: 'youtube', title, addedAt: 1, favourite: false, playCount: 0 })
const playTracks = vi.fn(async () => {})
vi.mock('@/music/player', () => ({ usePlayer: { getState: () => ({ playTracks, current: () => ({ id: 'b', title: 'Song B' }) }) } }))

const exec = vi.fn(async (a: string, p: unknown) => ({ text: `${a}:${JSON.stringify(p)}`, source: 'local' as const, ok: true }))
beforeEach(() => { playTracks.mockClear(); exec.mockClear(); useSearch.getState().setShown(null) })

describe('Bobo and the music search', () => {
  it('runs the shared search for "show … songs" and never plays', async () => {
    const r = await musicSearchFlow('Bobo, show Shreya Ghoshal songs', 'chat', exec)
    expect(r?.text).toContain('searchMusic'); expect(exec).toHaveBeenCalledWith('searchMusic', { query: 'shreya ghoshal songs' }, { source: 'chat' }); expect(playTracks).not.toHaveBeenCalled()
  })
  it('finds albums by a composer', async () => { await musicSearchFlow('Find Harris Jayaraj albums', 'chat', exec); expect(exec).toHaveBeenCalledWith('searchMusic', { query: 'harris jayaraj albums' }, { source: 'chat' }) })
  it('leaves non-music requests alone', async () => {
    expect(await musicSearchFlow('show my tasks', 'chat', exec)).toBeNull()
    expect(await musicSearchFlow('find the weather', 'chat', exec)).toBeNull()
  })
  it('"play the second one" means the second item shown', async () => {
    useSearch.getState().setShown({ at: Date.now(), query: 'x', items: [{ type: 'song', hit: { id: 'a', title: 'Song A', availability: 'playable', score: 1, track: t('a', 'Song A') } }, { type: 'song', hit: { id: 'b', title: 'Song B', availability: 'playable', score: 1, track: t('b', 'Song B') } }] })
    const r = await musicSearchFlow('play the second one', 'chat', exec)
    expect(playTracks).toHaveBeenCalledWith([expect.objectContaining({ id: 'b' })], 0); expect(r?.text).toBe('Playing: Song B.')
  })
  it('does not pretend a metadata-only song can play', async () => {
    useSearch.getState().setShown({ at: Date.now(), query: 'x', items: [{ type: 'song', hit: { id: 'm', title: 'Named Only', availability: 'metadata', score: 1 } }] })
    const r = await musicSearchFlow('play the first one', 'chat', exec)
    expect(playTracks).not.toHaveBeenCalled(); expect(r?.ok).toBe(false)
  })
  it('ignores ordinals when nothing was shown, or the list is stale', async () => {
    expect(await musicSearchFlow('play the second one', 'chat', exec)).toBeNull()
    useSearch.getState().setShown({ at: Date.now() - 3_600_000, query: 'x', items: [{ type: 'song', hit: { id: 'a', title: 'A', availability: 'playable', score: 1, track: t('a', 'A') } }] })
    expect(await musicSearchFlow('play the first one', 'chat', exec)).toBeNull()
  })
})
