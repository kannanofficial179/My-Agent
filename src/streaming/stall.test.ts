import { deleteVideo, saveProgress, updateVideo } from './library'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { closeDb, getDb } from '@/db/db'

// A stand-in for the embedded player: it records what it was asked and lets the test report states.
let state: (code: number) => void = () => {}
let built = 0
const asked: string[] = [], put: unknown[][] = [], options: Record<string, unknown> = {}
let api: () => void = () => {}
vi.mock('@/music/backends', async (original) => ({
  ...(await original<typeof import('@/music/backends')>()),
  loadYouTubeApi: async () => ({
    Player: class {
      constructor(_el: unknown, o: { events: { onReady: () => void; onStateChange: (e: { data: number }) => void; onApiChange: () => void } }) { built++; api = o.events.onApiChange; state = (data) => o.events.onStateChange({ data }); setTimeout(o.events.onReady, 0) }
      playVideo() { asked.push('play') } pauseVideo() { asked.push('pause') } getOption(_m: string, o: string) { return options[o] } setOption(_m: string, o: string, v: unknown) { put.push([o, v]) } destroy() {} seekTo() {} getCurrentTime() { return 30 } getDuration() { return 100 } getVolume() { return 100 } isMuted() { return false } getAvailablePlaybackRates() { return [1] } cueVideoById() { asked.push('cue') } loadVideoById() { asked.push('load') } mute() { asked.push('mute') } unMute() {} setPlaybackRate(r: number) { asked.push(`rate ${r}`) } loadModule(m: string) { asked.push(m) } unloadModule() {}
    },
  }),
}))
const { attach, openVideo, pause, play, retry, seek, pickCaptions, save, setCaptions, setCaptionSize, setSleep, STALL_MS, stop, toggleMute, useVideo } = await import('./player')

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); built = 0; asked.length = 0; useVideo.setState({ muted: false, captions: false })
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

it('pressing Play on the video that is already playing carries on instead of loading it again', async () => {
  await start(); asked.length = 0; useVideo.setState({ position: 30, mini: true })
  await openVideo('v', { autoplay: true })
  expect(asked).toEqual(['play']); expect(built).toBe(1); expect(useVideo.getState()).toMatchObject({ status: 'playing', position: 30, mini: false })
})
it('a reloaded player keeps the speed, captions and silence that were chosen', async () => {
  await start(); setCaptions(true); toggleMute(); useVideo.setState({ rate: 1.5 }); asked.length = 0
  retry(); await vi.advanceTimersByTimeAsync(20)
  expect(built).toBe(2); expect(asked).toEqual(expect.arrayContaining(['mute', 'rate 1.5', 'captions']))
})
it('mute pressed while the video is still loading is not lost', async () => {
  attach(document.createElement('div')); await openVideo('v', { autoplay: true }); toggleMute(); expect(useVideo.getState().muted).toBe(true)
  await vi.advanceTimersByTimeAsync(20); expect(asked).toContain('mute')
})
it('only a skip in a playing video counts as a jump', async () => {
  await start(); seek(50); seek(60); expect(useVideo.getState().jumped).toBe(2)
  state(2); play(); expect(useVideo.getState().jumped).toBe(0)
})
it('a video renamed while it plays has its new name in the player', async () => {
  await start(); await updateVideo('v', { title: 'New name' }); await vi.advanceTimersByTimeAsync(50); expect(useVideo.getState().video?.title).toBe('New name')
})
it('the sleep timer pauses the video on time, and is gone afterwards', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); await start(); setSleep(Date.now() + 10 * 60_000); await vi.advanceTimersByTimeAsync(9 * 60_000); expect(useVideo.getState().status).toBe('playing')
  await vi.advanceTimersByTimeAsync(61_000); expect(asked).toContain('pause'); expect(useVideo.getState().sleep).toBeNull()
})
it('nothing follows a video when autoplay is off or the timer is set to its end; loop starts it over', async () => {
  const end = async () => { state(0); await vi.advanceTimersByTimeAsync(50) }
  await start(); useVideo.setState({ repeat: true }); await end(); expect(asked).toContain('play')
  asked.length = 0; setSleep('end'); await end(); expect(asked).toEqual([]); expect(useVideo.getState()).toMatchObject({ status: 'ended', sleep: null }); useVideo.setState({ repeat: false })
})
it('captions chosen in Tamil are translated from the video’s own, or taken from it when it has them', async () => {
  await start(); options.tracklist = [{ languageCode: 'en', displayName: 'English' }]; options.translationLanguages = [{ languageCode: 'ta', languageName: 'Tamil' }]
  pickCaptions({ code: 'ta', translate: true }); api(); expect(put.at(-1)).toEqual(['track', { languageCode: 'en', translationLanguage: { languageCode: 'ta', languageName: 'Tamil' } }])
  options.tracklist = [{ languageCode: 'en' }, { languageCode: 'ta' }]; api(); expect(put.at(-1)).toEqual(['track', { languageCode: 'ta' }])
  setCaptionSize(2); expect(put.at(-1)).toEqual(['fontSize', 2]); setCaptionSize(0); pickCaptions(null); expect(put.at(-1)).toEqual(['track', { languageCode: 'en' }])
})
it('a video deleted while it plays stays deleted: neither it nor its history is written back', async () => {
  await start(); useVideo.setState({ position: 40 }); const rename = updateVideo('v', { title: 'Late' }), saved = save(); stop(); await deleteVideo('v'); await Promise.all([rename, saved, updateVideo('v', { title: 'Later' }), saveProgress('v', 50, 100)])
  const db = await getDb(); expect(await db.get('videos', 'v')).toBeUndefined(); expect(await db.get('watchHistory', 'v')).toBeUndefined()
})
