import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { closeDb, getDb } from '@/db/db'

// A stand-in for the embedded player: it records what it was asked and lets the test report states.
let state: (code: number) => void = () => {}
let built = 0
vi.mock('@/music/backends', async (original) => ({
  ...(await original<typeof import('@/music/backends')>()),
  loadYouTubeApi: async () => ({
    Player: class {
      constructor(_el: unknown, o: { events: { onReady: () => void; onStateChange: (e: { data: number }) => void } }) { built++; state = (data) => o.events.onStateChange({ data }); setTimeout(o.events.onReady, 0) }
      playVideo() {} pauseVideo() {} destroy() {} seekTo() {} getCurrentTime() { return 30 } getDuration() { return 100 } getVolume() { return 100 } isMuted() { return false } getAvailablePlaybackRates() { return [1] } cueVideoById() {} loadVideoById() {}
    },
  }),
}))
const { attach, openVideo, pause, play, seek, STALL_MS, stop, useVideo } = await import('./player')

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); built = 0
  await (await getDb()).put('videos', { id: 'v', youtubeVideoId: 'abc', title: 'Clip', sourceUrl: '', category: 'other', createdAt: 1, updatedAt: 1 })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
// stop() saves the position without waiting; let that land before the database is closed
afterEach(async () => { stop(); vi.useRealTimers(); vi.restoreAllMocks(); await new Promise((r) => setTimeout(r, 50)) })

const start = async () => {
  attach(document.createElement('div')); await openVideo('v', { autoplay: true }); await vi.advanceTimersByTimeAsync(5); play(); state(1)
}

it('reloads a video stuck buffering once, then says so instead of looping', async () => {
  await start()
  expect(built).toBe(1)
  state(3)
  expect(useVideo.getState().status).toBe('buffering')
  await vi.advanceTimersByTimeAsync(STALL_MS + 50)
  expect(built).toBe(2)
  state(3)
  await vi.advanceTimersByTimeAsync(STALL_MS + 50)
  expect(useVideo.getState().status).toBe('error')
  expect(built).toBe(2)
})

it('leaves a video that recovers on its own alone', async () => {
  await start(); state(3); state(1)
  await vi.advanceTimersByTimeAsync(STALL_MS * 2)
  expect(built).toBe(1)
  expect(useVideo.getState().status).toBe('playing')
})

it('waits for the internet rather than reloading while offline', async () => {
  await start(); state(3)
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await vi.advanceTimersByTimeAsync(STALL_MS + 50)
  expect(built).toBe(1)
  expect(useVideo.getState()).toMatchObject({ status: 'paused', notice: expect.stringContaining('Waiting for the internet') })
})

it('shows one steady sign from opening to playing, and pausing answers at once', async () => {
  const seen: string[] = [], off = useVideo.subscribe((s, was) => { if (s.status !== was.status) seen.push(s.status) })
  attach(document.createElement('div')); await openVideo('v', { autoplay: true }); await vi.advanceTimersByTimeAsync(5); expect(useVideo.getState()).toMatchObject({ status: 'loading', begun: false })
  state(3); state(1); expect(seen).toEqual(['loading', 'buffering', 'playing']); expect(useVideo.getState().begun).toBe(true)
  state(3); pause(); expect(useVideo.getState().status).toBe('paused'); state(3); expect(useVideo.getState().status).toBe('paused'); off()                  // jumping in a paused video doesn't look like playing
})
it('a browser that refuses to start leaves a play button, not an endless spinner', async () => {
  attach(document.createElement('div')); await openVideo('v', { autoplay: true }); await vi.advanceTimersByTimeAsync(8100); expect(useVideo.getState().status).toBe('ready')
})

it('the time stays where you jumped to while YouTube still reports the old place', async () => { await start(); seek(80); state(2); expect(useVideo.getState().position).toBe(80); seek(31); state(2); expect(useVideo.getState().position).toBe(30) })
