import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import * as lib from './library'
import { restoreQueue, setBackendFactories, usePlayer } from './player'
import type { Backend, Handlers } from './backends'
import { parseRequest } from './request'
import { featuring, fits, speaks, useRadio } from './discover'
import { setSearchKey, type MusicVideo } from '@/streaming/search'
import { parseStreaming } from '@/streaming/commands'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from '@/agent/context'
import { handleMessage, setPreprocessor } from '@/agent/dialogue'

const fake = (kind: 'local' | 'youtube') => (h: Handlers): Backend => ({ kind, async load() {}, async play() { h.state('playing') }, pause() { h.state('paused') }, seek() {}, setVolume() {}, release() {} })
const video = (id: string, title: string, o: Partial<MusicVideo> = {}): MusicVideo => ({ id, title, channel: 'Label', description: '', tags: [], durationSec: 240, embeddable: true, ...o })
const many = (prefix: string, names: string[], o: Partial<MusicVideo>) => names.map((n, i) => video(`${prefix}${i}`.padEnd(11, 'x'), `${n} | ${prefix}`, o))
const WORDS = ['Alpha', 'Bravo', 'Carol', 'Delta', 'Echo', 'Fable', 'Gamma', 'Hotel', 'India', 'Julia', 'Kilo', 'Lima']
const CATALOGUE: Record<string, MusicVideo[]> = {
  hindi: many('hin', WORDS, { audioLanguage: 'hi' }),
  tamil: many('tam', WORDS, { audioLanguage: 'ta', tags: ['melody'] }),
  harris: many('har', WORDS, { audioLanguage: 'ta', description: 'Music: Harris Jayaraj\nSinger: Someone' }),
  anbe: [video('anbexxxxxxx', 'En Anbe Video Song | Movie', { audioLanguage: 'ta' }), video('jukexxxxxxx', 'En Anbe Jukebox')],
}
let searches: string[] = []; let delay: Record<string, number> = {}
function stubYouTube() {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url); let items: unknown[] = []
    if (u.pathname.endsWith('/search')) {
      const q = u.searchParams.get('q')!.toLowerCase(); searches.push(q)
      const key = Object.keys(CATALOGUE).find((k) => q.includes(k))
      if (key && delay[key]) await new Promise((r) => setTimeout(r, delay[key]))
      items = (key ? CATALOGUE[key] : []).map((v) => ({ id: { videoId: v.id }, snippet: { title: v.title } }))
    } else {
      const all = Object.values(CATALOGUE).flat()
      items = u.searchParams.get('id')!.split(',').map((id) => all.find((v) => v.id === id)!).map((v) => ({ id: v.id, snippet: { title: v.title, channelTitle: v.channel, description: v.description, tags: v.tags, defaultAudioLanguage: v.audioLanguage }, contentDetails: { duration: 'PT4M' }, status: { embeddable: v.embeddable } }))
    }
    return new Response(JSON.stringify({ items }), { status: 200 })
  }))
}
const say = (t: string) => handleMessage(t, { now: new Date(2026, 11, 8, 10, 0, 0) })
const P = () => usePlayer.getState()
const langs = () => P().queue.map((t) => t.language)
const settle = () => vi.waitFor(() => expect(useRadio.getState().radio?.preparing).toBe(false))

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); window.location.hash = '#/'; localStorage.clear()
  await useApp.getState().reload(); await usePA.getState().load()
  P().stop(); useRadio.setState({ radio: null }); setBackendFactories({ local: fake('local'), youtube: fake('youtube') })
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  searches = []; delay = {}; setSearchKey('test-key'); stubYouTube()
  await lib.addYouTubeTrack({ url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Un Alaginile', artist: 'Anirudh' })
})

describe('understanding the request', () => {
  it.each([
    ['Play Hindi songs', { kind: 'play', language: 'hindi' }],
    ['Bobo, play Harris Jayaraj songs.', { kind: 'play', artist: 'Harris Jayaraj' }],
    ['Play Hindi songs by Arijit Singh', { kind: 'play', language: 'hindi', artist: 'Arijit Singh' }],
    ['Play Tamil melody songs', { kind: 'play', language: 'tamil', mode: 'melody' }],
    ['Play a Hindi song', { kind: 'play', single: true, language: 'hindi' }],
    ['anirudh paatu podu', { kind: 'play', artist: 'Anirudh' }],
    ['play classical music', { kind: 'play', genre: 'classical' }],
    ['Add Tamil songs', { kind: 'add', language: 'tamil' }],
    ['More', { kind: 'more' }],
    ['More Harris Jayaraj songs', { kind: 'more', artist: 'Harris Jayaraj' }],
    ['more melodies from Harris Jayaraj', { kind: 'more', mode: 'melody', artist: 'Harris Jayaraj' }],
    ['Make it romantic', { kind: 'refine', mode: 'romantic' }],
    ['avoid songs I already heard', { kind: 'more', avoidHeard: true }],
    ['how many songs are in the queue?', { kind: 'count' }],
    ['Play the first one', { kind: 'nth', n: 1 }],
    ['Shuffle this queue', { kind: 'shuffle' }],
    ['Play Un Alaginile', null],
    ['play Anirudh Hukum', null],
    ['remind me to play Hindi songs', null],
  ])('%s', (text, want) => { const got = parseRequest(text); if (want === null) expect(got).toBeNull(); else expect(got).toMatchObject(want as object) })
})

describe('music or video', () => {
  it.each([
    ['Bobo, play Bachelor movie', 'bachelor movie'], ['Bachelor padam podu', 'bachelor movie'], ['play Tamil movies', 'tamil movies'], ['watch Bachelor movie', 'bachelor movie'],
  ])('%s is a video search', (text, query) => expect(parseStreaming(text)).toMatchObject({ action: 'findStreamingVideos', params: { query } }))
  it.each(['play Bachelor song', 'play Bachelor movie songs', 'play Harris Jayaraj songs', 'play Un Alaginile', 'play Hindi songs'])('%s stays with music', (text) => expect(parseStreaming(text)).toBeNull())
  it('a movie request pauses the music, shows results and claims nothing is playing', async () => {
    await useApp.getState().patchSettings({ streamingEnabled: true })
    await say('Play Un Alaginile')
    const r = await say('play Harris movie')
    expect(r.text).toMatch(/results/); expect(r.text).not.toMatch(/^Playing/); expect(P().status).toBe('paused')
  })
})

describe('changing settings by asking', () => {
  const s = () => useApp.getState().settings
  it('switches, sets values, and keeps data sharing manual', async () => {
    await say('turn on auto fetch'); expect(s().agentAutoFetch).toBe(true)
    await say('autonomous search off'); expect(s().agentAutoFetch).toBe(false)
    await say('disable game sounds'); expect(s().gameSound).toBe(false); expect(s().sound).toBe(true)
    await say('set the daily goal to 30 minutes'); expect(s().dailyGoalMinutes).toBe(30)
    expect((await say('enable data sharing')).ok).toBe(false); expect(s().agentShareData).toBe(false)
  })
})

describe('checking what a video really is', () => {
  it('language needs evidence, and another language rules it out', () => {
    expect(speaks(video('a', 'Kesariya', { audioLanguage: 'hi' }), 'hindi')).toBe(true)
    expect(speaks(video('a', 'Kesariya'), 'hindi')).toBe(false)
    expect(speaks(video('a', 'Kesariya Tamil Version', { audioLanguage: 'hi' }), 'hindi')).toBe(false)
    expect(speaks(video('a', 'Some song', { audioLanguage: 'ta' }), 'hindi')).toBe(false)
  })
  it('a singer is not taken for the composer', () => {
    const v = video('a', 'Song', { description: 'Music: Anirudh\nSinger: Sid Sriram' })
    expect(featuring(v, 'Anirudh')).toBe(true); expect(featuring(v, 'Sid Sriram')).toBe(true); expect(featuring(v, 'Sid Sriram', 'composer')).toBe(false)
  })
  it('jukeboxes and blocked videos are not songs', () => {
    expect(fits(video('a', 'Hindi Jukebox', { audioLanguage: 'hi' }), { language: 'hindi' })).toBe(false)
    expect(fits(video('a', 'Song', { audioLanguage: 'hi', embeddable: false }), { language: 'hindi' })).toBe(false)
  })
})

describe('queues', () => {
  it('asks before fetching; yes replaces the Tamil queue with Hindi only', async () => {
    await say('Play Un Alaginile')
    const r = await say('Play Hindi songs')
    expect(r.text).toMatch(/Shall I fetch/); expect(searches).toEqual([]); expect(P().current()?.title).toBe('Un Alaginile')
    await say('yes'); await settle()
    expect(P().queue.length).toBeGreaterThan(5); expect(new Set(langs())).toEqual(new Set(['hindi']))
  })
  it('no keeps the saved music and searches nothing', async () => {
    await say('Play Un Alaginile'); await say('Play Hindi songs'); await say('no')
    expect(searches).toEqual([]); expect(P().queue.map((t) => t.title)).toEqual(['Un Alaginile'])
  })
  it('with Auto-fetch on, it fetches without asking', async () => {
    await useApp.getState().patchSettings({ agentAutoFetch: true })
    await say('Play Un Alaginile'); const r = await say('Play Hindi songs'); await settle()
    expect(r.text).not.toMatch(/Shall I/); expect(new Set(langs())).toEqual(new Set(['hindi']))
    await useApp.getState().patchSettings({ agentAutoFetch: false })
  })
  it('without a key it says so and changes nothing', async () => {
    setSearchKey(''); await say('Play Un Alaginile'); const r = await say('Play Hindi songs')
    expect(r.ok).toBe(false); expect(r.text).toMatch(/API key/); expect(P().current()?.title).toBe('Un Alaginile')
  })
  it('Hindi, then Tamil melody replaces it, then adding appends', async () => {
    await say('Play Hindi songs'); await say('yes'); await settle()
    await say('Play Tamil melody songs'); await say('yes'); await settle()
    expect(new Set(langs())).toEqual(new Set(['tamil'])); const before = P().queue.map((t) => t.id)
    await say('Add Hindi songs'); await say('yes')
    expect(P().queue.slice(0, before.length).map((t) => t.id)).toEqual(before); expect(langs().slice(before.length)).toContain('hindi')
  })
  it('artist radio starts one song, then fills the queue without repeats', async () => {
    await say('Play Harris Jayaraj songs'); const r = await say('yes'); expect(r.text).toMatch(/preparing the queue/)
    const first = P().current()!.id; await settle()
    expect(P().current()!.id).toBe(first); expect(P().queue.length).toBe(12); expect(new Set(P().queue.map((t) => t.id)).size).toBe(12)
    expect((await say('how many songs are in the queue')).text).toMatch(/^12 songs/)
    await P().next(); expect(P().current()!.id).not.toBe(first)
  })
  it('the newest request wins over a slower search', async () => {
    await say('Play Hindi songs'); const slow = (delay.hindi = 80, say('yes'))
    await new Promise((r) => setTimeout(r, 20)); await say('Play Un Alaginile'); await slow
    await new Promise((r) => setTimeout(r, 120))
    expect(P().queue.map((t) => t.title)).toEqual(['Un Alaginile'])
  })
  it('a song that is not saved is searched for only after yes, and a jukebox is not it', async () => {
    const r = await say('Play the song En Anbe'); expect(r.text).toMatch(/Shall I search/); expect(searches).toEqual([])
    await say('yes'); expect(P().current()?.title).toMatch(/En Anbe Video Song/)
  })
  it('nothing found keeps what is playing', async () => {
    await say('Play Un Alaginile'); await say('Play Malayalam songs'); const r = await say('yes')
    expect(r.ok).toBe(false); expect(P().current()?.title).toBe('Un Alaginile')
  })
  it('the queue comes back paused after a refresh', async () => {
    await say('Play Un Alaginile'); const id = P().current()!.id; const saved = localStorage.getItem('gm-music-queue')!
    P().stop(); localStorage.setItem('gm-music-queue', saved); await restoreQueue()
    expect(P().current()?.id).toBe(id); expect(P().status).toBe('paused')
  })
})
