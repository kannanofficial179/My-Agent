import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import * as lib from '@/music/library'
import { setBackendFactories, usePlayer, installMediaSession } from '@/music/player'
import type { Backend, Handlers } from '@/music/backends'
import { useSleep } from '@/music/sleep'
import { buildQueue, classifyMood, classifyTrack, trackLanguage } from '@/music/mood'
import { getDj } from '@/music/dj'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { parseDj } from './nlp/musicDj'
import { ALL_ACTIONS } from './actions/registry'
import type { Track } from '@/db/types'

const NOW = new Date(2026, 11, 6, 21, 0, 0)
let log: string[] = []; let failPlay = false
const fake = (kind: 'local' | 'youtube') => (h: Handlers): Backend => ({ kind, async load(t) { log.push(`${kind}:load:${t.title}`) }, async play() { if (failPlay) throw new Error('Playback failed'); log.push(`${kind}:play`); h.state('playing') }, pause() { log.push(`${kind}:pause`); h.state('paused') }, seek() {}, setVolume(v) { log.push(`vol:${v.toFixed(2)}`) }, release() {} })
const SONGS: [string, string][] = [
  ['Mass Entry Theme', 'Anirudh'], ['Vaathi Coming', 'Anirudh'], ['Beast Mode Intro', 'Anirudh'], ['Rowdy Baby Party', 'Dhanush'], ['Master Theme Mass', 'Anirudh'],
  ['Calm Rain Piano', 'Soft Keys'], ['Peaceful Evening', 'Soft Keys'], ['Lofi Chill Study', 'Beats'], ['Sleep Lullaby', 'Moon'], ['Soft Acoustic Relax', 'Ana'],
  ['Happy Day Smile', 'Sun'], ['Good Vibes Only', 'Sun'], ['Sad Tears Alone', 'Sid Sriram'], ['Kadhal Love Song', 'Harris Jayaraj'], ['Murugan Devotional', 'SPB'], ['Plain Track', 'Nobody'],
]
const IDS = ['dQw4w9WgXcQ', '9bZkp7q19f0', 'kJQP7kiw5Fk', 'oHg5SJYRHA0', 'fJ9rUzIMcZQ', 'hTWKbfoikeg', 'JGwWNGJdvx8', 'RgKAFK5djSk', 'CevxZvSJLk8', 'e-ABhgiw1Q4', 'YQHsXMglC9A', '60ItHLz5WEA', 'lp-EO5I60KA', 'kXYiU_JCYtU', 'fLexgOxsZu0', '3AtDnEC4zak']
async function seed(n = SONGS.length) { for (let i = 0; i < n; i++) await lib.addYouTubeTrack({ url: `https://youtu.be/${IDS[i]}`, title: SONGS[i][0], artist: SONGS[i][1] }) }
const say = (t: string) => handleMessage(t, { now: NOW })
const titles = () => usePlayer.getState().queue.map((t) => t.title)

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); window.location.hash = '#/'; localStorage.clear()
  await useApp.getState().reload(); await usePA.getState().load()
  usePlayer.getState().stop(); useSleep.getState().cancel(); log = []; failPlay = false; setBackendFactories({ local: fake('local'), youtube: fake('youtube') })
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})
afterEach(() => { vi.useRealTimers() })

describe('music intent understanding (English, Tamil, Thanglish)', () => {
  it.each([
    ['Enakku feel-good songs venum.', 'feelgood'], ['Mass songs podu', 'mass'], ['Konjam melody songs play pannu', 'melody'],
    ['Sad songs kekkanum', 'sad'], ['Night time relaxing music podu', 'relax'], ['Workout songs play pannu', 'workout'], ['Focus panna music venum', 'focus'],
    ['Old Tamil hits podu', 'nostalgia'], ['English party songs venum', 'party'], ['Surprise me with some good songs', 'surprise'], ['maasss songs podu', 'mass'], ['play some romantic songs', 'romantic'],
  ])('%s', (text, mode) => { expect(parseDj(text)).toMatchObject({ kind: 'mood', mode }) })
  it('languages are understood', () => { expect(parseDj('Old Tamil hits podu')).toMatchObject({ language: 'tamil' }); expect(parseDj('English party songs venum')).toMatchObject({ language: 'english' }) })
  it.each([
    ['30 minutes la music stop pannidu', { kind: 'sleep', minutes: 30 }], ['15 minutes la music stop pannu', { kind: 'sleep', minutes: 15 }], ['One hour music play pannu', { kind: 'sleep', minutes: 60, alsoPlay: true }],
    ['30 minutes music play pannitu stop pannidu', { kind: 'sleep', minutes: 30, alsoPlay: true }], ['Indha playlist mudinja stop pannidu', { kind: 'sleep', sleepKind: 'queue' }],
    ['Night 11 ku music stop pannanum', { kind: 'sleep', atClock: { h: 23, m: 0 } }], ['Sleep mode activate pannu', { kind: 'sleep', minutes: 30 }], ['Timer cancel pannu', { kind: 'sleep_cancel' }],
    ['Timer 15 minutes extend pannu', { kind: 'sleep_extend', minutes: 15 }], ['stop after this song', { kind: 'sleep', sleepKind: 'track' }],
    ['Next enna song?', { kind: 'next_info' }], ['Queue-la enna songs irukku?', { kind: 'queue_show' }], ['Indha song remove pannu', { kind: 'remove_current' }], ['Innum 5 mass songs add pannu', { kind: 'mood', mode: 'mass', count: 5, add: true }],
    ['Last song repeat pannu', { kind: 'repeat', mode: 'one' }], ['indha song skip pannu', { kind: 'skip' }], ['Innum konjam energetic-ah venum', { kind: 'boost', boost: 'energetic' }], ['Music konjam slow pannu', { kind: 'boost', boost: 'calmer' }],
    ['Indha song maari innum songs play pannu', { kind: 'similar' }], ['Last time play panna songs maari podu', { kind: 'history' }], ['same mood-la continue pannu', { kind: 'continue' }], ['Stop music', { kind: 'stop' }],
  ])('%s', (text, want) => expect(parseDj(text)).toMatchObject(want as object))
  it('does not hijack other requests', () => { for (const s of ['add https://youtu.be/dQw4w9WgXcQ called Calm Piano', 'Create a focus playlist', 'start a 25 minute focus session', 'Remind me to relax at 5 PM', 'play my music', 'Naalaikku morning remind pannu']) expect(parseDj(s), s).toBeNull() })
})

describe('mood classification and queue generation', () => {
  const mk = (title: string, artist = '', extra: Partial<Track> = {}): Track => ({ id: title, kind: 'youtube', title, artist, addedAt: 1, favourite: false, playCount: 0, ...extra })
  it('classifies from real metadata, says nothing when there is no evidence', () => {
    expect(classifyMood(mk('Mass Entry Theme'))[0].mode).toBe('mass'); expect(classifyMood(mk('Calm Rain Piano'))[0].mode).toBe('relax'); expect(classifyMood(mk('Plain Track'))).toEqual([])
    expect(classifyTrack(mk('Happy Day'), 'feelgood').evidence).toContain('happy'); expect(trackLanguage(mk('Song', 'Anirudh'))).toBe('tamil')
  })
  it('ranks only tracks that match; unrelated ones are never claimed', () => {
    const all = SONGS.map(([t, a]) => mk(t, a)); const q = buildQueue(all, { mode: 'mass', rng: () => 0 })
    expect(q.tracks.length).toBeGreaterThanOrEqual(4); expect(q.tracks.every((t) => classifyTrack(t, 'mass').score > 0)).toBe(true); expect(q.tracks.map((t) => t.title)).not.toContain('Sleep Lullaby')
    expect(q.estimated).toBe(true)
  })
  it('relax mode avoids high-energy tracks', () => {
    const all = SONGS.map(([t, a]) => mk(t, a)); const r = buildQueue(all, { mode: 'relax', rng: () => 0 }).tracks.map((t) => t.title)
    expect(r).toContain('Calm Rain Piano'); expect(r).not.toContain('Mass Entry Theme'); expect(r).not.toContain('Rowdy Baby Party')
  })
  it('recently played songs drop down and dislikes are excluded', () => {
    const all = SONGS.map(([t, a]) => mk(t, a)); const now = Date.now()
    const q = buildQueue(all, { mode: 'mass', rng: () => 0, now, history: [{ trackId: 'Mass Entry Theme', at: now - 60_000 }], dislikes: ['Vaathi Coming'] }).tracks.map((t) => t.title)
    expect(q).not.toContain('Vaathi Coming'); expect(q[0]).not.toBe('Mass Entry Theme')
  })
  it('too few matches: reports the shortfall and offers real alternatives, never fakes tracks', () => {
    const all = [mk('Mass One'), mk('Plain A'), mk('Plain B', '', { favourite: true })]; const q = buildQueue(all, { mode: 'mass' })
    expect(q.matched).toBe(1); expect(q.shortfall).toBeGreaterThan(0); expect(q.alternatives.map((t) => t.title)).toContain('Plain B'); expect(all.map((t) => t.id)).toEqual(expect.arrayContaining(q.tracks.map((t) => t.id)))
  })
  it('does not put the same song twice', () => {
    const all = [mk('Mass Hit', 'A', { id: 'a' }), mk('Mass Hit', 'A', { id: 'b' }), mk('Mass Two', 'A')]; expect(buildQueue(all, { mode: 'mass', rng: () => 0 }).tracks).toHaveLength(2)
  })
})

describe('the DJ builds and updates the real queue', () => {
  it('"Mass songs podu!" builds a queue of real library songs and starts playback', async () => {
    await seed(); const r = await say('Mass songs podu!')
    expect(r.ok).toBe(true); expect(r.text).toMatch(/Mass mode ON/); const q = usePlayer.getState()
    expect(q.status).toBe('playing'); expect(q.queue.length).toBeGreaterThanOrEqual(4); expect(q.queue.every((t) => SONGS.some((s) => s[0] === t.title))).toBe(true); expect(titles()).not.toContain('Sleep Lullaby')
    expect(getDj()?.mode).toBe('mass'); expect(log.some((l) => l.startsWith('youtube:play'))).toBe(true)
  })
  it('feel-good request in Thanglish answers in Thanglish', async () => { await seed(); const r = await say('Enakku feel-good songs venum.'); expect(r.ok).toBe(true); expect(r.text).toMatch(/feel-good songs select panni queue prepare panren/); expect(titles()).toContain('Happy Day Smile') })
  it('empty library: says so, nothing plays', async () => { const r = await say('Mass songs podu'); expect(r.ok).toBe(false); expect(r.text).toMatch(/library is empty/i); expect(usePlayer.getState().status).toBe('idle') })
  it('no matches: explains and offers real alternatives instead of a fake queue', async () => {
    await seed(); const d = await say('Travel songs venum'); expect(d.ok).toBe(false); expect(d.text).toMatch(/no suitable Travel songs in your library of/); expect(usePlayer.getState().status).toBe('idle')
  })
  it('follow-up "innum konjam energetic-ah venum" keeps the song playing and re-ranks the upcoming ones', async () => {
    await seed(); await say('Mass songs podu'); const cur = usePlayer.getState().current()!.id; log = []
    const r = await say('Innum konjam energetic-ah venum'); expect(r.ok).toBe(true); expect(r.text).toMatch(/more energetic/); expect(usePlayer.getState().current()!.id).toBe(cur); expect(log.filter((l) => l.includes(':load:'))).toEqual([])
    expect(getDj()?.boost).toBe('energetic')
  })
  it('a follow-up without a session asks for a mood instead of guessing', async () => { await seed(); const r = await say('Innum konjam energetic-ah venum'); expect(r.ok).toBe(true); expect(r.text).toMatch(/mood/i); expect(usePlayer.getState().status).toBe('idle') })
  it('"Innum 5 mass songs add pannu" appends only songs that are not already queued', async () => {
    await seed(); await say('Relaxing music podu'); const before = titles().length; const r = await say('Innum 5 mass songs add pannu'); expect(r.ok).toBe(true)
    const after = titles(); expect(after.length).toBeGreaterThan(before); expect(new Set(after).size).toBe(after.length)
    await say('Innum 5 mass songs add pannu'); expect(new Set(titles()).size).toBe(titles().length)
  })
  it('queue questions and edits work on the real queue', async () => {
    await seed(); await say('Mass songs podu'); const up = await say('Queue-la enna songs irukku?'); expect(up.text).toMatch(/Up next/); const nx = await say('Next enna song?'); expect(nx.text).toMatch(/Up next/)
    const first = usePlayer.getState().current()!.title; const n = titles().length; const rm = await say('Indha song remove pannu'); expect(rm.ok).toBe(true); expect(titles().length).toBe(n - 1); expect(titles()).not.toContain(first)
    const sk = await say('indha song skip pannu'); expect(sk.ok).toBe(true); const rp = await say('Last song repeat pannu'); expect(rp.ok).toBe(true); expect(usePlayer.getState().repeat).toBe('one')
  })
  it('playback failure is reported, never faked as success', async () => { await seed(); failPlay = true; const r = await say('Mass songs podu'); expect(r.ok).toBe(false); expect(usePlayer.getState().status).toBe('error') })
  it('offline: streamed songs are not queued; local songs still play', async () => {
    await seed(4); Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const r = await say('Mass songs podu'); expect(r.ok).toBe(false); expect(usePlayer.getState().status).toBe('idle')
    const file = new File([new Uint8Array(64).fill(1)], 'Mass Local Beast.mp3', { type: 'audio/mpeg' }); expect((await lib.importLocalFile(file)).ok).toBe(true)
    const r2 = await say('Mass songs podu'); expect(r2.ok).toBe(true); expect(titles().every((t) => /Local/.test(t))).toBe(true)
  })
  it('every DJ action is a real registered, uniquely named action', () => {
    const names = ALL_ACTIONS.map((a) => a.name); expect(new Set(names).size).toBe(names.length)
    for (const n of ['searchMusicLibrary', 'analyseAvailableTracks', 'classifyMusicMood', 'generateMusicQueue', 'playMusic', 'pauseMusic', 'resumeMusic', 'stopMusic', 'nextTrack', 'previousTrack', 'seekTrack', 'shuffleQueue', 'repeatQueue', 'addToQueue', 'removeFromQueue', 'reorderQueue', 'getCurrentTrack', 'getUpcomingTracks', 'getPlaybackStatus', 'createPlaylist', 'addToFavourites', 'startSleepTimer', 'extendSleepTimer', 'cancelSleepTimer', 'getListeningHistory', 'setMusicMood']) expect(names, n).toContain(n)
  })
})

describe('sleep timer', () => {
  it('"30 minutes la music stop pannidu" starts a real timer, keeps the queue, fades, then stops playback at expiry', async () => {
    await seed(); await say('Mass songs podu'); const q = titles(); const r = await say('30 minutes la music stop pannidu'); expect(r.ok).toBe(true); expect(r.text).toMatch(/stops in/)
    expect(useSleep.getState().timer?.kind).toBe('time'); expect(titles()).toEqual(q); expect(usePlayer.getState().status).toBe('playing')
    const end = useSleep.getState().timer!.endsAt!; const real = Date.now
    Date.now = () => end - 5_000; useSleep.getState().tick(); expect(log.some((l) => /^vol:0\.[0-7]\d$/.test(l))).toBe(true)   // fading below the 0.80 volume
    Date.now = () => end + 1; useSleep.getState().tick(); Date.now = real
    expect(usePlayer.getState().status).toBe('idle'); expect(useSleep.getState().timer).toBeNull()
  })
  it('"Timer 15 minutes extend pannu" updates the existing timer instead of creating another', async () => {
    await seed(); await say('Mass songs podu'); await say('30 minutes la stop pannidu'); const a = useSleep.getState().timer!.endsAt!
    const r = await say('Timer 15 minutes extend pannu'); expect(r.ok).toBe(true); expect(useSleep.getState().timer!.endsAt).toBe(a + 15 * 60_000)
  })
  it('extend with no timer fails honestly; cancel removes the timer', async () => {
    expect((await say('Timer 15 minutes extend pannu')).ok).toBe(false); await seed(); await say('Mass songs podu'); await say('20 minutes la stop pannu')
    expect((await say('Timer cancel pannu')).ok).toBe(true); expect(useSleep.getState().timer).toBeNull(); expect((await say('Timer cancel pannu')).ok).toBe(false)
  })
  it('"Stop music" stops immediately and cancels the timer', async () => { await seed(); await say('Mass songs podu'); await say('20 minutes la stop pannu'); const r = await say('Stop music'); expect(r.ok).toBe(true); expect(r.text).toMatch(/timer is cancelled/); expect(usePlayer.getState().status).toBe('idle'); expect(useSleep.getState().timer).toBeNull() })
  it('"30 minutes music play pannitu stop pannidu" starts playback and the timer', async () => { await seed(); const r = await say('30 minutes music play pannitu stop pannidu'); expect(r.ok).toBe(true); expect(usePlayer.getState().status).toBe('playing'); expect(useSleep.getState().timer?.kind).toBe('time') })
  it('"stop after this song" waits for the song to end, then stops instead of advancing', async () => {
    let h: Handlers | undefined; setBackendFactories({ youtube: (hh) => { h = hh; return fake('youtube')(hh) } })
    await seed(); await say('Mass songs podu'); const cur = usePlayer.getState().current()!.id; const r = await say('Indha song mudinja stop pannidu'); expect(r.ok).toBe(true); expect(useSleep.getState().timer?.kind).toBe('track')
    h!.state('ended'); await vi.waitFor(() => expect(usePlayer.getState().status).toBe('paused')); expect(usePlayer.getState().current()!.id).toBe(cur); expect(useSleep.getState().timer).toBeNull()
  })
  it('"Night 11 ku music stop pannanum" sets a clock-time timer for the next 11 PM', async () => {
    await seed(); await say('Mass songs podu'); const r = await say('Night 11 ku music stop pannanum'); expect(r.ok).toBe(true); const d = new Date(useSleep.getState().timer!.endsAt!); expect(d.getHours()).toBe(23); expect(d.getTime()).toBeGreaterThan(Date.now())
  })
  it('the timer is stored so it survives an app restart, and an expired one is dropped', async () => {
    useSleep.getState().start('time', 20); expect(JSON.parse(localStorage.getItem('hobbay-sleep-timer')!).endsAt).toBeGreaterThan(Date.now())
    localStorage.setItem('hobbay-sleep-timer', JSON.stringify({ kind: 'time', startedAt: 1, endsAt: Date.now() - 1000, fadeMs: 1 }))
    vi.resetModules(); const fresh = await import('@/music/sleep'); expect(fresh.useSleep.getState().timer).toBeNull()
  })
})

describe('background playback and persistence', () => {
  it('lock-screen / notification controls are wired to the real player', () => {
    const handlers: Record<string, () => void> = {}
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: { setActionHandler: (a: string, fn: () => void) => { handlers[a] = fn }, metadata: null, playbackState: 'none' } })
    expect(installMediaSession()).toBe(true); for (const a of ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto', 'stop']) expect(typeof handlers[a], a).toBe('function')
  })
  it('the mood session is remembered across a restart (stored), so follow-ups still work', async () => { await seed(); await say('Mass songs podu'); expect(JSON.parse(localStorage.getItem('hobbay-dj-session')!).mode).toBe('mass') })
  it('the queue is built from the saved library after a restart', async () => { await seed(); await closeDb(); const r = await say('Sad songs kekkanum'); expect(r.ok).toBe(true); expect(titles()).toContain('Sad Tears Alone') })
})
