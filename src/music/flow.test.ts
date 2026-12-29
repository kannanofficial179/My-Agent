import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import type { Track } from '@/db/types'
import { useApp } from '@/store/app'
import type { Backend, Handlers } from './backends'

const mixes: Record<string, string[]> = {}, names: Record<string, string> = {}
vi.mock('./backends', async (original) => ({ ...(await original<typeof import('./backends')>()), expandPlaylist: vi.fn(async (list: string) => mixes[list] ?? []) }))
vi.mock('./youtube', async (original) => ({ ...(await original<typeof import('./youtube')>()), fetchLinkMeta: vi.fn(async (r: { videoId: string }) => (names[r.videoId] ? { title: names[r.videoId], artist: `Artist ${r.videoId}` } : null)) }))

import { flowFrom, installAutoplay, topUp } from './autoplay'
import { expandPlaylist } from './backends'
import { arrange, clashes, feeling, isCalm, nameKey, useFlow, setAuto } from './flow'
import * as lib from './library'
import { FADE_OUT, setBackendFactories, usePlayer } from './player'
import { rhythmOf, tempoGap } from './rhythm'

const song = (id: string, title: string, o: Partial<Track> = {}): Track => ({ id, kind: 'youtube', title, artist: `A ${id}`, ytVideoId: id, addedAt: 1, favourite: false, playCount: 0, ...o })
const plain = { mood: null, queue: [], rng: () => 0 }
let h: Handlers, volume = 0
const fake = (handlers: Handlers): Backend => { h = handlers; return { kind: 'youtube', async load() {}, async play() { h.state('playing') }, pause() { h.state('paused') }, seek() {}, setVolume(v) { volume = v }, release() {} } }
const queue = () => usePlayer.getState().queue.map((t) => t.id)
const web = (on: boolean) => useApp.setState({ settings: { ...useApp.getState().settings, agentAutoFetch: on, musicAutoplay: true, musicBlend: true } })

describe('choosing what follows', () => {
  it('after a sad song never a kuthu or a happy one, and the other way round', () => {
    expect(clashes('sad', song('a', 'Marana Kuthu song'))).toBe(true); expect(clashes('sad', song('a', 'Happy day'))).toBe(true)
    expect(clashes('kuthu', song('a', 'Sad breakup song'))).toBe(true)
    expect(clashes('sad', song('a', 'Po Nee Po'))).toBe(false)                            // nothing known against it
    expect(clashes('sad', song('a', 'Po Nee Po', { userMoods: { sad: 'no' } }))).toBe(true)
  })
  it('reads the feeling from the song, or from what most of its Mix agrees on', () => {
    expect(feeling(song('a', 'Sad love failure song'))).toBe('sad')
    const mix = [1, 2, 3, 4].map((n) => ({ id: `${n}`, title: `Song ${n}`, tags: ['kuthu'] }))
    expect(feeling(song('a', 'Naaka Mukka'), mix)).toBe('kuthu'); expect(feeling(song('a', 'Naaka Mukka'), mix.slice(0, 2))).toBeNull()
  })
  it('follows the Mix, uses your saved copy, and leaves out other uploads of a song already there', () => {
    const seed = song('s', 'Kanave Kanave (Lyrics)'), mine = song('lib', 'Po Nee Po', { ytVideoId: 'm1' })
    const got = arrange(seed, { library: [mine], mixes: [{ weight: 1, songs: [{ id: 'm0', title: 'Kanave Kanave - Video Song | David' }, { id: 'm1', title: 'PO NEE PO' }, { id: 'm2', title: 'Pirai Thedum' }, { id: 'm3', title: 'Local Marana Kuthu' }] }] }, 5, { ...plain, mood: 'sad', queue: [seed] })
    expect(got.map((t) => t.id)).toEqual(['lib', 'yt-m2'])
    expect(nameKey(song('x', 'Kanave Kanave (Lyrics)'))).toBe(nameKey(song('y', 'Kanave Kanave - Video Song | David')))
  })
  it('puts a song that several Mixes agree on before one that is only at the end of one', () => {
    const list = (...ids: string[]) => ids.map((id) => ({ id, title: `Tune ${id}` })), seed = song('s', 'Seed')
    const got = arrange(seed, { library: [], mixes: [{ weight: 1, songs: list('a', 'b', 'c', 'd', 'trend', 'e') }, { weight: 0.5, songs: list('e', 'a', 'b') }, { weight: 0.5, songs: list('e', 'c') }] }, 6, { ...plain, queue: [seed] }).map((t) => t.id)
    expect(got.indexOf('yt-e')).toBeLessThan(got.indexOf('yt-trend')); expect(got).toHaveLength(6)
  })
  it('leaves popular dance songs out after a calm song, also when its name says nothing', () => {
    const list = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: `n${from + i}`, title: `Tune n${from + i}x` }))
    expect(isCalm(null, list(0, 20), list(18, 20))).toBe(true); expect(isCalm(null, list(0, 20), list(5, 20))).toBe(false); expect(isCalm('sad', list(0, 20), list(0, 20))).toBe(true); expect(isCalm('kuthu', list(0, 20), [])).toBe(false)
    const seed = song('s', 'Seed'), got = arrange(seed, { library: [], mixes: [{ songs: list(0, 5), weight: 1 }], against: list(0, 1) }, 5, { ...plain, queue: [seed] }); expect(got.map((t) => t.id)).toEqual(['yt-n1', 'yt-n2', 'yt-n3', 'yt-n4'])
  })
  it('keeps the tempo close and does not play one artist three times running', () => {
    const seed = song('s', 'Seed', { bpm: 80, language: 'tamil' }), at = (id: string, bpm: number, artist = id) => song(id, `Tune ${id}x`, { bpm, artist, language: 'tamil' })
    expect(arrange(seed, { library: [at('fast', 150), at('near', 84)], mixes: [] }, 2, { ...plain, queue: [seed] })[0].id).toBe('near')
    const l = [...['p', 'q', 'r', 'z'].map((id) => at(id, 82, 'Same')), at('other', 82)]
    const who = arrange({ ...seed, artist: 'Same' }, { library: l, mixes: [] }, 5, { ...plain, queue: [{ ...seed, artist: 'Same' }] }).slice(0, 3).map((t) => t.id); expect(who).toContain('other')
  })
})

describe('rhythm', () => {
  const beat = (bpm: number, level = 0.6) => { const rate = 11025, x = new Float32Array(rate * 30), gap = (60 / bpm) * rate; for (let i = 0; i < x.length; i++) { const p = i % gap; x[i] = level * Math.exp(-p / 500) * Math.sin(i * 0.35) } return x }
  it.each([72, 96, 128, 160])('hears %i beats a minute', (bpm) => { expect(tempoGap(rhythmOf(beat(bpm)).bpm!, bpm)).toBeLessThan(0.12) })
  it('tells loud from quiet, and claims no beat for silence', () => {
    expect(rhythmOf(beat(120, 0.9)).energy).toBeGreaterThan(rhythmOf(beat(120, 0.08)).energy + 0.3); expect(rhythmOf(new Float32Array(11025 * 20))).toEqual({ energy: 0 })
  })
})

describe('the flow in the player', () => {
  beforeEach(async () => {
    usePlayer.getState().stop(); usePlayer.setState({ repeat: 'off' }); setAuto([]); localStorage.clear(); vi.mocked(expandPlaylist).mockClear()
    closeDb(); await new Promise<void>((r) => { const q = indexedDB.deleteDatabase('grandmaster-ai'); q.onsuccess = q.onerror = q.onblocked = () => r() })
    setBackendFactories({ youtube: fake }); for (const k of Object.keys(mixes)) delete mixes[k]
    mixes.RDsad1 = ['sad1', ...Array.from({ length: 30 }, (_, i) => `m${i}`)]; for (let i = 0; i < 30; i++) names[`m${i}`] = `Pain number${'abcdefghijklmnopqrstuvwxyzABCD'[i]}${i}`
    names.m3 = 'Marana Kuthu party'
  })
  const sad = song('sad1', 'Sad song of tears')
  it('adds the songs of the Mix after the one you chose, without the one that breaks the mood', async () => {
    web(true); await flowFrom(sad); await topUp()
    expect(queue()).toHaveLength(26); expect(queue()[0]).toBe('sad1'); expect(queue()).toContain('yt-m0'); expect(queue()).not.toContain('yt-m3')
    expect(useFlow.getState().mood).toBe('sad'); expect(useFlow.getState().auto).toHaveLength(25)
  })
  it('without Web Fetch asks YouTube for nothing and uses the library', async () => {
    web(false); await lib.putTrack(song('l1', 'Tears again')); await lib.putTrack(song('l2', 'Dance party kuthu')); await flowFrom(sad); await topUp()
    expect(queue()).toEqual(['sad1', 'l1']); expect(expandPlaylist).not.toHaveBeenCalled()
  })
  it('stays off when Autoplay is off', async () => {
    web(true); useApp.setState({ settings: { ...useApp.getState().settings, musicAutoplay: false } }); await flowFrom(sad); expect(await topUp()).toBe(0); expect(queue()).toEqual(['sad1'])
  })
  it('chooses again after two of its songs are skipped early, and does not bring those back', async () => {
    web(true); const stop = installAutoplay(0); await flowFrom(sad); await vi.waitFor(() => expect(queue()).toHaveLength(26))
    const [, one, two] = queue(); await usePlayer.getState().next(); await usePlayer.getState().next(); await usePlayer.getState().next()
    await vi.waitFor(() => { const at = usePlayer.getState().index; expect(queue().slice(at + 1)).toHaveLength(25) })
    const at = usePlayer.getState().index; expect(queue().slice(at + 1)).not.toContain(one); expect(queue().slice(at + 1)).not.toContain(two); stop()
  })
  it('starts the next song by itself when the last one ended before the songs were found', async () => {
    web(true); await flowFrom(sad); await usePlayer.getState().next(); expect(usePlayer.getState().ranOut).toBe(true)
    await topUp(); await vi.waitFor(() => expect(usePlayer.getState().index).toBe(1)); expect(usePlayer.getState().status).toBe('playing')
  })
  it('fades a song out at its end and the next one in, and is at full level again after a jump back', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      web(false); usePlayer.getState().setVolume(1); await usePlayer.getState().playTracks([song('a', 'One'), song('b', 'Two')], 0, { shuffle: false }); expect(volume).toBe(1)
      h.time(200_000 - FADE_OUT, 200_000); await vi.advanceTimersByTimeAsync(FADE_OUT); expect(volume).toBeLessThan(0.2)
      usePlayer.getState().seek(10_000); expect(volume).toBe(1)
      h.time(200_000 - FADE_OUT, 200_000); await vi.advanceTimersByTimeAsync(FADE_OUT); h.state('ended'); await vi.advanceTimersByTimeAsync(100)
      expect(usePlayer.getState().index).toBe(1); expect(volume).toBeLessThan(0.4); await vi.advanceTimersByTimeAsync(2000); expect(volume).toBe(1)
      h.time(200_000 - 1000, 200_000); await vi.advanceTimersByTimeAsync(1000); expect(volume).toBe(1)          // nothing follows: the last song isn't cut short
    } finally { vi.useRealTimers() }
  })
})
