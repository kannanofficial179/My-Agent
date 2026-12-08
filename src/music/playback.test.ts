import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import type { Track } from '@/db/types'
import type { Handlers } from './backends'
import { setBackendFactories, usePlayer } from './player'

let h: Handlers; let calls: string[] = []; let release: () => void
const t: Track = { id: 'a', kind: 'youtube', title: 'A', addedAt: 1, favourite: false, playCount: 0 }
const P = () => usePlayer.getState()
beforeEach(async () => {
  await closeDb(); calls = []; P().stop()
  setBackendFactories({ youtube: (x) => { h = x; return { kind: 'youtube', load: () => new Promise<void>((r) => { release = r }), async play() { calls.push('play') }, pause() { calls.push('pause') }, seek() {}, setVolume() {}, release() {} } } })
})
describe('playback never starts or claims to play by itself', () => {
  it('nothing is queued or playing on a fresh start', () => { expect(P().status).toBe('idle'); expect(P().queue).toEqual([]) })
  it('a stream is not "playing" until the player says so', async () => { const done = P().playTracks([t]); release(); await done; expect(P().status).toBe('loading'); h.state('playing'); expect(P().status).toBe('playing') })
  it('pause while loading is honoured', async () => { const done = P().playTracks([t]); P().pause(); release(); await done; expect(calls).not.toContain('play'); expect(P().status).toBe('paused') })
  it('a late start after stop is switched off', async () => { const done = P().playTracks([t]); P().stop(); release(); await done; h.state('playing'); expect(calls.at(-1)).toBe('pause'); expect(P().status).toBe('idle') })
  it('buffering is given time instead of blaming the connection', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response())))   // buffering on a working connection
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const done = P().playTracks([t]); release(); await vi.waitFor(() => expect(calls).toContain('play')); await done
      h.state('buffering'); await vi.advanceTimersByTimeAsync(30_000); expect(P().status).toBe('loading'); expect(P().needsTap).toBe(false)
      h.state('playing'); expect(P().status).toBe('playing')
    } finally { vi.useRealTimers() }
  })
  it('a refused autoplay asks for one tap, and that tap is allowed to play', async () => {
    const done = P().playTracks([t]); release(); await done
    h.state('blocked'); expect(P().needsTap).toBe(true); expect(P().showVideo).toBe(true); expect(P().status).toBe('paused')
    calls = []; h.state('playing'); expect(P().status).toBe('playing'); expect(P().needsTap).toBe(false); expect(calls).not.toContain('pause')
  })
  it('a pause from the phone stays paused', async () => {
    const done = P().playTracks([t]); release(); await done; h.state('playing'); calls = []
    h.state('paused'); await new Promise((r) => setTimeout(r, 1200)); expect(P().status).toBe('paused'); expect(calls).not.toContain('play')
  })
})
