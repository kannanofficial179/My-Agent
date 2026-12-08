import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import type { Track } from '@/db/types'
import { checkNetwork, useNetwork } from '@/lib/network'
import type { Handlers } from './backends'
import { setBackendFactories, usePlayer } from './player'
import { asksStreaming, streamingReport } from './streaming'

let h: Handlers; let calls: string[] = []
const track = (id: string): Track => ({ id, kind: 'youtube', ytVideoId: id, title: id, addedAt: 1, favourite: false, playCount: 0 })
const P = () => usePlayer.getState()
const connected = (on: boolean) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(on)
  vi.stubGlobal('fetch', vi.fn(() => (on ? Promise.resolve(new Response()) : Promise.reject(new Error('down')))))
}
const start = async () => { await P().playTracks([track('a'), track('b')]); h.state('playing'); h.time(42_000, 200_000); calls = [] }

beforeEach(async () => {
  await closeDb(); P().stop(); connected(true); useNetwork.setState({ status: 'online' }); calls = []
  setBackendFactories({ youtube: (x) => { h = x; return { kind: 'youtube', async load(t, ms) { calls.push(`load ${t.id} ${ms}`) }, async play() { calls.push('play') }, pause() { calls.push('pause') }, seek() {}, setVolume() {}, release() {}, bufferedMs: () => 60_000 } } })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterEach(() => { P().stop(); vi.useRealTimers(); vi.restoreAllMocks() })

const drop = async () => { connected(false); h.state('buffering'); await vi.advanceTimersByTimeAsync(3500) }
const restore = async () => { connected(true); await checkNetwork(); await vi.advanceTimersByTimeAsync(10) }

describe('network interruption', () => {
  it('buffering is never shown as playing', async () => { await start(); h.state('buffering'); expect(P().status).toBe('loading') })
  it('an empty buffer with no internet pauses and keeps the position', async () => {
    await start(); await drop()
    expect(P().status).toBe('paused'); expect(P().waiting).toBe(true); expect(P().position).toBe(42_000); expect(P().lastStop?.reason).toBe('network')
  })
  it('reconnecting resumes the same song from that position, once', async () => {
    await start(); await drop(); calls = []; await restore(); await checkNetwork()
    expect(calls).toEqual(['load a 42000', 'play'])
  })
  it('a pause pressed while waiting is respected', async () => { await start(); await drop(); P().pause(); calls = []; await restore(); expect(calls).toEqual([]) })
  it('a song that ends offline waits at the next one', async () => {
    await start(); connected(false); h.state('ended'); await vi.advanceTimersByTimeAsync(10)
    expect(P().index).toBe(1); expect(P().waiting).toBe(true); calls = []; await restore(); expect(calls).toContain('load b 0')
  })
  it('reports real numbers', async () => { await start(); expect(streamingReport('online')).toContain('0:18 is buffered'); expect(asksStreaming('Why did my music stop?')).toBe(true); expect(asksStreaming('How much of the next song is ready?')).toBe(true); expect(asksStreaming('play some melody songs')).toBe(false) })
})
