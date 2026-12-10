import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import type { Track } from '@/db/types'
import { installAutoplay, topUp } from './autoplay'
import type { Backend, Handlers } from './backends'
import * as lib from './library'
import { setBackendFactories, usePlayer } from './player'

const fake = (h: Handlers): Backend => ({ kind: 'youtube', async load() {}, async play() { h.state('playing') }, pause() { h.state('paused') }, seek() {}, setVolume() {}, release() {} })
const song = (id: string): Track => ({ id, kind: 'youtube', title: `Song ${id}`, artist: 'Same Composer', ytVideoId: id, addedAt: 1, favourite: false, playCount: 0 })
const ids = () => usePlayer.getState().queue.map((t) => t.id)

beforeEach(async () => {
  usePlayer.getState().stop(); usePlayer.setState({ repeat: 'off' })
  closeDb(); await new Promise<void>((r) => { const q = indexedDB.deleteDatabase('grandmaster-ai'); q.onsuccess = q.onerror = q.onblocked = () => r() })
  setBackendFactories({ youtube: fake })
  for (let i = 0; i < 40; i++) await lib.putTrack(song(`s${i}`))
})
const start = () => usePlayer.getState().playTracks([song('s0'), song('s1'), song('s2')], 0, { shuffle: false })

describe('autoplay', () => {
  it('adds similar songs after a short list, keeping the list first', async () => {
    const stop = installAutoplay(0)
    await start()
    await vi.waitFor(() => expect(ids().length).toBe(26))
    expect(ids().slice(0, 3)).toEqual(['s0', 's1', 's2'])
    expect(new Set(ids()).size).toBe(26)
    stop()
  })
  it('adds nothing while Repeat is on, or after you clear the queue', async () => {
    await start()
    usePlayer.setState({ repeat: 'all' })
    expect(await topUp()).toBe(0)
    usePlayer.setState({ repeat: 'off' })
    usePlayer.getState().clearQueue()
    expect(await topUp()).toBe(0)
    expect(ids()).toEqual(['s0'])
  })
  it('does not bring back a song you removed', async () => {
    await start()
    usePlayer.getState().removeFromQueue(1)
    await topUp()
    expect(ids()).not.toContain('s1')
  })
  it('plays the songs you queue before the rest of the list, in the order you added them', async () => {
    await start()
    usePlayer.getState().addToQueue(song('s9')); usePlayer.getState().addToQueue(song('s8'))
    expect(ids()).toEqual(['s0', 's9', 's8', 's1', 's2'])
    usePlayer.getState().toggleShuffle()
    expect(ids().slice(0, 3)).toEqual(['s0', 's9', 's8'])
    usePlayer.getState().toggleShuffle()
    expect(ids()).toEqual(['s0', 's9', 's8', 's1', 's2'])
  })
})
