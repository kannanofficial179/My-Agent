import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb, getDb } from '@/db/db'
import { applyBackup, createBackup, parseBackup } from '@/db/backup'
import * as lib from './library'
import { readTags } from './tags'
import { setBackendFactories, usePlayer } from './player'
import { createLocalBackend, type Backend, type Handlers } from './backends'

const ID = 'dQw4w9WgXcQ'
const file = (name: string, bytes = 2048, type = 'audio/mpeg') => new File([new Uint8Array(bytes).fill(7)], name, { type })

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai')
  usePlayer.getState().stop(); usePlayer.setState({ shuffle: false, repeat: 'off' })
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

describe('library — YouTube references', () => {
  it('saves the original url, ids and the user-provided title; never downloads anything', async () => {
    const f = vi.spyOn(globalThis, 'fetch')
    const r = await lib.addYouTubeTrack({ url: `https://youtu.be/${ID}?t=30`, title: 'My song', artist: 'Me' })
    expect(r.ok && r.value).toMatchObject({ kind: 'youtube', title: 'My song', ytVideoId: ID, ytStart: 30, url: `https://www.youtube.com/watch?v=${ID}` })
    expect(f).not.toHaveBeenCalled(); f.mockRestore()
  })
  it('rejects invalid links and detects duplicates', async () => {
    expect((await lib.addYouTubeTrack({ url: 'https://example.com/x' })).ok).toBe(false)
    await lib.addYouTubeTrack({ url: `https://youtu.be/${ID}` }); const d = await lib.addYouTubeTrack({ url: `https://www.youtube.com/watch?v=${ID}` })
    expect(d.ok && d.duplicate).toBe(true); expect(await lib.listTracks()).toHaveLength(1)
  })
  it('stores playlist links with their list id', async () => {
    const r = await lib.addYouTubeTrack({ url: 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf', title: 'Study mix' })
    expect(r.ok && r.value).toMatchObject({ ytListId: 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf', title: 'Study mix' })
  })
})

describe('library — local audio', () => {
  it('imports audio into IndexedDB (blob + metadata) and survives a reconnect', async () => {
    const r = await lib.importLocalFile(file('Night_Drive.mp3'), { probe: false })
    expect(r.ok && r.value).toMatchObject({ kind: 'local', title: 'Night Drive', fileName: 'Night_Drive.mp3', size: 2048 })
    await closeDb()                                                         // simulate an app restart
    const [t] = await lib.listTracks(); expect(t.title).toBe('Night Drive')
    expect(await lib.getAudioBlob(t)).toBeTruthy(); expect(await lib.hasAudio(t)).toBe(true)
  })
  it('rejects non-audio, empty and oversized files and skips duplicates', async () => {
    expect((await lib.importLocalFile(new File(['x'], 'notes.txt', { type: 'text/plain' }))).ok).toBe(false)
    expect((await lib.importLocalFile(file('empty.mp3', 0))).ok).toBe(false)
    const big = file('big.mp3', 10); Object.defineProperty(big, 'size', { value: lib.MAX_FILE_BYTES + 1 }); expect((await lib.importLocalFile(big)).ok).toBe(false)
    await lib.importLocalFile(file('a.mp3'), { probe: false }); const d = await lib.importLocalFile(file('a.mp3'), { probe: false }); expect(d.ok && d.duplicate).toBe(true)
  })
  it('reads ID3 title, artist, album and cover art', async () => {
    const enc = (id: string, body: number[]) => [...id].map((c) => c.charCodeAt(0)).concat([0, 0, 0, body.length, 0, 0], body)
    const text = (s: string) => [3, ...new TextEncoder().encode(s)]
    const png = [0x89, 0x50, 0x4e, 0x47]
    const apic = [0, ...[...'image/png'].map((c) => c.charCodeAt(0)), 0, 3, 0, ...png]
    const frames = [...enc('TIT2', text('Aurora')), ...enc('TPE1', text('Luna')), ...enc('TALB', text('Dawn')), ...enc('APIC', apic)]
    const size = frames.length; const head = [0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]
    const t = await readTags(new Blob([new Uint8Array([...head, ...frames, 0, 0, 0])]))
    expect(t).toMatchObject({ title: 'Aurora', artist: 'Luna', album: 'Dawn' }); expect(t.artwork).toMatch(/^data:image\/png;base64,/)
  })
  it('malformed tags never throw', async () => { expect(await readTags(new Blob([new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 5, 1, 2])]))).toEqual({}) })
  it('deleting a track removes its audio and its playlist entries', async () => {
    const t = (await lib.importLocalFile(file('a.mp3'), { probe: false })) as { ok: true; value: { id: string; fileId: string } }
    const p = (await lib.createPlaylist('Mix', [t.value.id])) as { ok: true; value: { id: string } }
    await lib.deleteTrack(t.value.id)
    expect(await (await getDb()).get('musicFiles', t.value.fileId)).toBeUndefined(); expect((await lib.getPlaylist(p.value.id))!.trackIds).toEqual([])
  })
})

describe('library — favourites, search, recents, history', () => {
  it('favourites, search and recency', async () => {
    const a = await lib.addYouTubeTrack({ url: `https://youtu.be/${ID}`, title: 'Rainy Jazz', artist: 'Coltrane' }); await new Promise((r) => setTimeout(r, 5))
    const b = await lib.importLocalFile(file('Focus_Beats.mp3'), { probe: false })
    if (!a.ok || !b.ok) throw new Error('setup')
    await lib.toggleFavourite(a.value.id)
    const all = await lib.listTracks()
    expect(lib.searchTracks(all, 'jazz').map((t) => t.title)).toEqual(['Rainy Jazz']); expect(lib.searchTracks(all, 'coltrane')).toHaveLength(1)
    expect(lib.searchTracks(all, '', 'favourites').map((t) => t.title)).toEqual(['Rainy Jazz']); expect(lib.searchTracks(all, '', 'local').map((t) => t.title)).toEqual(['Focus Beats'])
    expect(lib.recentlyAdded(all)[0].title).toBe('Focus Beats')
    expect(lib.addedBetween(all, Date.now() - 86400000, Date.now() + 1000)).toHaveLength(2); expect(lib.addedBetween(all, 0, 1)).toHaveLength(0)
  })
  it('records playback history and counts', async () => {
    const a = await lib.addYouTubeTrack({ url: `https://youtu.be/${ID}`, title: 'X' }); if (!a.ok) throw new Error('setup')
    await lib.logPlay(a.value); await lib.logPlay(a.value)
    expect((await lib.listHistory()).length).toBe(2); expect((await lib.getTrack(a.value.id))!.playCount).toBe(2)
    expect(lib.recentlyPlayed(await lib.listTracks())).toHaveLength(1); await lib.clearHistory(); expect(await lib.listHistory()).toHaveLength(0)
  })
})

describe('playlists', () => {
  it('create, rename, add, remove, reorder, favourite, delete — and persist', async () => {
    const t1 = await lib.addYouTubeTrack({ url: `https://youtu.be/${ID}`, title: 'One' }); const t2 = await lib.importLocalFile(file('two.mp3'), { probe: false }); const t3 = await lib.importLocalFile(file('three.mp3'), { probe: false })
    if (!t1.ok || !t2.ok || !t3.ok) throw new Error('setup')
    const p = await lib.createPlaylist('Focus'); if (!p.ok) throw new Error('setup')
    expect((await lib.createPlaylist('  focus ')).ok && (await lib.createPlaylist('focus') as { duplicate?: boolean }).duplicate).toBe(true)
    expect((await lib.createPlaylist('   ')).ok).toBe(false)
    await lib.addToPlaylist(p.value.id, [t1.value.id, t2.value.id, t3.value.id, t1.value.id])             // duplicates ignored
    expect((await lib.getPlaylist(p.value.id))!.trackIds).toEqual([t1.value.id, t2.value.id, t3.value.id])
    await lib.reorderPlaylist(p.value.id, 2, 0); expect((await lib.getPlaylist(p.value.id))!.trackIds).toEqual([t3.value.id, t1.value.id, t2.value.id])
    expect(await lib.reorderPlaylist(p.value.id, 0, 9)).toBeNull()
    await lib.removeFromPlaylist(p.value.id, t1.value.id); await lib.renamePlaylist(p.value.id, 'Deep Focus'); await lib.togglePlaylistFavourite(p.value.id)
    await closeDb(); const [got] = await lib.listPlaylists()
    expect(got).toMatchObject({ name: 'Deep Focus', favourite: true, trackIds: [t3.value.id, t2.value.id] })
    expect(await lib.deletePlaylist(got.id)).toBe(true); expect(await lib.listPlaylists()).toHaveLength(0); expect((await lib.listTracks())).toHaveLength(3)   // tracks stay
  })
})

// ------------------------------------------------------------------ player
const fakeBackend = (kind: 'local' | 'youtube') => {
  const log: string[] = []
  let h!: Handlers
  const factory = (handlers: Handlers): Backend => { h = handlers; return { kind, async load(t) { log.push(`load:${t.title}`) }, async play() { log.push('play'); h.state('playing') }, pause() { log.push('pause'); h.state('paused') }, seek(ms) { log.push(`seek:${ms}`) }, setVolume(v) { log.push(`vol:${v}`) }, release() { log.push('release') } } }
  return { factory, log, handlers: () => h }
}
const tr = (id: string, kind: 'local' | 'youtube' = 'local') => ({ id, kind, title: id, addedAt: 1, favourite: false, playCount: 0, ytVideoId: kind === 'youtube' ? ID : undefined, fileId: kind === 'local' ? `f${id}` : undefined }) as import('@/db/types').Track

describe('player controls', () => {
  it('play, pause, next, previous, seek, volume', async () => {
    const L = fakeBackend('local'); setBackendFactories({ local: L.factory }); const p = usePlayer.getState()
    await p.playTracks([tr('a'), tr('b'), tr('c')]); expect(usePlayer.getState().status).toBe('playing'); expect(usePlayer.getState().current()!.id).toBe('a')
    usePlayer.getState().pause(); expect(usePlayer.getState().status).toBe('paused'); await usePlayer.getState().toggle(); expect(usePlayer.getState().status).toBe('playing')
    await usePlayer.getState().next(); expect(usePlayer.getState().current()!.id).toBe('b')
    usePlayer.setState({ position: 5000 }); await usePlayer.getState().prev(); expect(usePlayer.getState().current()!.id).toBe('b'); expect(L.log).toContain('seek:0')    // restarts the track first
    usePlayer.setState({ position: 0 }); await usePlayer.getState().prev(); expect(usePlayer.getState().current()!.id).toBe('a')
    usePlayer.setState({ duration: 100000 }); usePlayer.getState().seek(40000); expect(usePlayer.getState().position).toBe(40000); expect(L.log).toContain('seek:40000')
    usePlayer.getState().setVolume(0.3); expect(usePlayer.getState().volume).toBe(0.3); expect(L.log).toContain('vol:0.3')
  })
  it('repeat modes and end-of-queue behaviour', async () => {
    const L = fakeBackend('local'); setBackendFactories({ local: L.factory })
    await usePlayer.getState().playTracks([tr('a'), tr('b')]); await usePlayer.getState().jumpTo(1)
    L.handlers().state('ended'); await vi.waitFor(() => expect(usePlayer.getState().status).toBe('paused'))              // repeat off → stops
    usePlayer.setState({ repeat: 'all' }); await usePlayer.getState().jumpTo(1); L.handlers().state('ended'); await vi.waitFor(() => expect(usePlayer.getState().current()!.id).toBe('a'))
    usePlayer.setState({ repeat: 'one' }); L.log.length = 0; L.handlers().state('ended'); await vi.waitFor(() => expect(L.log).toEqual(expect.arrayContaining(['seek:0', 'play']))); expect(usePlayer.getState().current()!.id).toBe('a')
    usePlayer.getState().cycleRepeat(); expect(usePlayer.getState().repeat).toBe('off')
  })
  it('shuffle keeps the current track first, includes everything, and restores order', async () => {
    setBackendFactories({ local: fakeBackend('local').factory }); const ids = ['a', 'b', 'c', 'd', 'e', 'f']
    await usePlayer.getState().playTracks(ids.map((i) => tr(i)), 2); usePlayer.getState().toggleShuffle()
    const s = usePlayer.getState(); expect(s.queue[0].id).toBe('c'); expect(s.queue.map((t) => t.id).sort()).toEqual(ids); expect(s.index).toBe(0)
    usePlayer.getState().toggleShuffle(); expect(usePlayer.getState().queue.map((t) => t.id)).toEqual(ids); expect(usePlayer.getState().current()!.id).toBe('c')
  })
  it('queue: add next, add last, move, remove, clear', async () => {
    setBackendFactories({ local: fakeBackend('local').factory })
    await usePlayer.getState().playTracks([tr('a'), tr('b')]); usePlayer.getState().enqueue(tr('x'), true); usePlayer.getState().enqueue(tr('y'))
    expect(usePlayer.getState().queue.map((t) => t.id)).toEqual(['a', 'x', 'b', 'y'])
    usePlayer.getState().moveInQueue(3, 1); expect(usePlayer.getState().queue.map((t) => t.id)).toEqual(['a', 'y', 'x', 'b'])
    usePlayer.getState().removeFromQueue(0); expect(usePlayer.getState().queue.map((t) => t.id)).toEqual(['a', 'y', 'x', 'b'])          // cannot remove the playing track
    usePlayer.getState().removeFromQueue(2); expect(usePlayer.getState().queue.map((t) => t.id)).toEqual(['a', 'y', 'b'])
    usePlayer.getState().clearQueue(); expect(usePlayer.getState().queue.map((t) => t.id)).toEqual(['a'])
  })
  it('an error is reported honestly and does not claim to be playing', async () => {
    const bad: Backend = { kind: 'local', async load() { throw new Error('The audio file for this track is not on this device.') }, async play() {}, pause() {}, seek() {}, setVolume() {}, release() {} }
    setBackendFactories({ local: () => bad }); await usePlayer.getState().playTracks([tr('a')])
    expect(usePlayer.getState().status).toBe('error'); expect(usePlayer.getState().error).toMatch(/not on this device/)
  })
  it('a browser autoplay block leaves the player paused with a hint', async () => {
    const blocked: Backend = { kind: 'local', async load() {}, async play() { throw Object.assign(new Error('blocked'), { name: 'NotAllowedError' }) }, pause() {}, seek() {}, setVolume() {}, release() {} }
    setBackendFactories({ local: () => blocked }); await usePlayer.getState().playTracks([tr('a')]); expect(usePlayer.getState().status).toBe('paused'); expect(usePlayer.getState().error).toMatch(/Tap play/)
  })
})

describe('offline behaviour', () => {
  it('skips YouTube tracks while offline and plays local ones', async () => {
    const L = fakeBackend('local'); const Y = fakeBackend('youtube'); setBackendFactories({ local: L.factory, youtube: Y.factory })
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    await usePlayer.getState().playTracks([tr('yt1', 'youtube'), tr('yt2', 'youtube'), tr('loc')]); const s = usePlayer.getState()
    expect(s.current()!.id).toBe('loc'); expect(s.status).toBe('playing'); expect(s.notice).toMatch(/offline/i); expect(Y.log).toEqual([])
  })
  it('a queue with only YouTube tracks explains why nothing plays offline', async () => {
    setBackendFactories({ youtube: fakeBackend('youtube').factory }); Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    await usePlayer.getState().playTracks([tr('yt1', 'youtube')]); expect(usePlayer.getState().status).toBe('error'); expect(usePlayer.getState().error).toMatch(/offline/i)
  })
  it('local playback needs no network at all', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline')); Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const r = await lib.importLocalFile(file('song.mp3'), { probe: false }); if (!r.ok) throw new Error('setup')
    const L = fakeBackend('local'); setBackendFactories({ local: L.factory }); await usePlayer.getState().playTracks([r.value])
    expect(usePlayer.getState().status).toBe('playing'); expect(f).not.toHaveBeenCalled(); f.mockRestore()
  })
})

describe('real HTMLAudioElement backend', () => {
  it('plays an imported blob, reports time, ends, and revokes object URLs', async () => {
    const audios: HTMLAudioElement[] = []
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) { audios.push(this); this.dispatchEvent(new Event('playing')); return Promise.resolve() })
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('pause')) })
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const created: string[] = []; const revoked: string[] = []
    URL.createObjectURL = vi.fn(() => { const u = `blob:test/${created.length}`; created.push(u); return u }); URL.revokeObjectURL = vi.fn((u: string) => { revoked.push(u) })
    const r = await lib.importLocalFile(file('song.mp3'), { probe: false }); const r2 = await lib.importLocalFile(file('song2.mp3'), { probe: false }); if (!r.ok || !r2.ok) throw new Error('setup')
    setBackendFactories({ local: createLocalBackend })
    await usePlayer.getState().playTracks([r.value, r2.value]); expect(usePlayer.getState().status).toBe('playing'); expect(audios[0].src).toBe('blob:test/0')
    Object.defineProperty(audios[0], 'duration', { value: 10, configurable: true }); audios[0].currentTime = 4; audios[0].dispatchEvent(new Event('timeupdate'))
    expect(usePlayer.getState().position).toBe(4000); expect(usePlayer.getState().duration).toBe(10000)
    usePlayer.getState().pause(); expect(usePlayer.getState().status).toBe('paused'); expect(pause).toHaveBeenCalled()
    await usePlayer.getState().play(); expect(usePlayer.getState().status).toBe('playing')
    audios[0].dispatchEvent(new Event('ended')); await vi.waitFor(() => expect(usePlayer.getState().current()!.id).toBe(r2.value.id))
    await vi.waitFor(() => expect(revoked).toContain('blob:test/0')); expect(play).toHaveBeenCalled()
    audios[0].dispatchEvent(new Event('error')); expect(usePlayer.getState().status).toBe('error')
  })
})

describe('local backup and restore', () => {
  it('library metadata is included in the backup and comes back after a wipe', async () => {
    const a = await lib.addYouTubeTrack({ url: `https://youtu.be/${ID}`, title: 'Saved' }); const b = await lib.importLocalFile(file('keep.mp3'), { probe: false }); if (!a.ok || !b.ok) throw new Error('setup')
    await lib.createPlaylist('Mix', [a.value.id, b.value.id]); await lib.toggleFavourite(a.value.id); await lib.logPlay(a.value)
    const text = await createBackup(); expect(JSON.parse(text).data.tracks).toHaveLength(2); expect(text).not.toContain('"blob"')
    const { wipeAll } = await import('@/db/db'); await wipeAll(); expect(await lib.listTracks()).toHaveLength(0)
    const parsed = parseBackup(text); if (!parsed.ok) throw new Error(parsed.error); await applyBackup(parsed.data, 'replace')
    const tracks = await lib.listTracks(); expect(tracks.map((t) => t.title).sort()).toEqual(['Saved', 'keep']); expect(tracks.find((t) => t.title === 'Saved')!.favourite).toBe(true)
    expect((await lib.listPlaylists())[0].trackIds).toHaveLength(2); expect(await lib.listHistory()).toHaveLength(1)
    // the audio itself is not part of the JSON backup → the restored local track must report it is missing
    const local = tracks.find((t) => t.kind === 'local')!; expect(await lib.hasAudio(local)).toBe(false)
  })
})

describe('YouTube embedded player backend (official IFrame API contract)', () => {
  type Ev = { onReady?: () => void; onStateChange?: (e: { data: number }) => void; onError?: (e: { data: number }) => void }
  let players: { opts: Record<string, unknown>; events: Ev; calls: string[] }[] = []
  beforeEach(() => {
    players = []; document.body.innerHTML = '<div id="gm-youtube-player"></div>'
    ;(window as unknown as { YT: unknown }).YT = {
      PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 },
      Player: class { calls: string[] = []; events: Ev; constructor(_el: unknown, o: { events: Ev }) { this.events = o.events; players.push({ opts: o as never, events: o.events, calls: this.calls }); setTimeout(() => o.events.onReady?.(), 0) }
        playVideo() { this.calls.push('play') } pauseVideo() { this.calls.push('pause') } seekTo(s: number) { this.calls.push(`seek:${s}`) } setVolume(v: number) { this.calls.push(`vol:${v}`) } getCurrentTime() { return 12.5 } getDuration() { return 200 } destroy() { this.calls.push('destroy') }
        loadVideoById(o: { videoId: string }) { this.calls.push(`load:${o.videoId}`) } loadPlaylist() { this.calls.push('loadPlaylist') } },
    }
  })
  it('creates the official player with the saved video id, honours start time and reports state/time', async () => {
    const { createYouTubeBackend } = await import('./backends'); const states: string[] = []; const times: number[] = []; const errors: string[] = []
    const b = createYouTubeBackend({ time: (ms) => times.push(ms), state: (s) => states.push(s), error: (m) => errors.push(m) })
    await b.load({ ...tr('y', 'youtube'), ytStart: 30 }, 30000)
    expect(players[0].opts).toMatchObject({ videoId: ID, playerVars: { playsinline: 1, start: 30 } })
    players[0].events.onStateChange!({ data: 1 }); expect(states).toContain('playing'); await new Promise((r) => setTimeout(r, 600)); expect(times.at(-1)).toBe(12500)
    players[0].events.onStateChange!({ data: 2 }); expect(states).toContain('paused'); players[0].events.onStateChange!({ data: 0 }); expect(states).toContain('ended')
    await b.load(tr('z', 'youtube')); expect(players[0].calls).toContain(`load:${ID}`); b.release()
  })
  it('shows a clear message when the owner disabled embedding (errors 101/150)', async () => {
    const { createYouTubeBackend } = await import('./backends'); const errors: string[] = []
    await createYouTubeBackend({ time() {}, state() {}, error: (m) => errors.push(m) }).load(tr('y', 'youtube'))
    players[0].events.onError!({ data: 101 }); players[0].events.onError!({ data: 150 }); players[0].events.onError!({ data: 100 })
    expect(errors[0]).toMatch(/does not allow it to be played in other apps/); expect(errors[2]).toMatch(/removed or is private/)
  })
  it('refuses to load YouTube while offline and when the player area is not visible', async () => {
    const { createYouTubeBackend } = await import('./backends'); const b = createYouTubeBackend({ time() {}, state() {}, error() {} })
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }); await expect(b.load(tr('y', 'youtube'))).rejects.toThrow(/internet/)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }); document.body.innerHTML = ''; await expect(b.load(tr('y', 'youtube'))).rejects.toThrow(/must stay visible/)
  })
  it('surfaces playback errors through the player store', async () => {
    const { createYouTubeBackend } = await import('./backends'); setBackendFactories({ youtube: createYouTubeBackend })
    await usePlayer.getState().playTracks([tr('y', 'youtube')]); players[0].events.onError!({ data: 101 })
    expect(usePlayer.getState().status).toBe('error'); expect(usePlayer.getState().error).toMatch(/does not allow/)
  })
})
