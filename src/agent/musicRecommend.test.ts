import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import * as lib from '@/music/library'
import { setBackendFactories, usePlayer } from '@/music/player'
import type { Backend, Handlers } from '@/music/backends'
import { useSleep } from '@/music/sleep'
import { buildQueue, classifyTrack, similarTracks } from '@/music/mood'
import { getDj } from '@/music/dj'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { parseDj } from './nlp/musicDj'
import type { Track } from '@/db/types'

const NOW = new Date(2026, 11, 6, 21, 0, 0)
const fake = (kind: 'local' | 'youtube') => (h: Handlers): Backend => ({ kind, async load() {}, async play() { h.state('playing') }, pause() { h.state('paused') }, seek() {}, setVolume() {}, release() {} })
const say = (t: string) => handleMessage(t, { now: NOW })
const titles = () => usePlayer.getState().queue.map((t) => t.title)
const cur = () => usePlayer.getState().current()?.title
const IDS = ['dQw4w9WgXcQ', '9bZkp7q19f0', 'kJQP7kiw5Fk', 'oHg5SJYRHA0', 'fJ9rUzIMcZQ', 'hTWKbfoikeg', 'JGwWNGJdvx8', 'RgKAFK5djSk', 'CevxZvSJLk8', 'e-ABhgiw1Q4', 'YQHsXMglC9A', '60ItHLz5WEA', 'lp-EO5I60KA', 'kXYiU_JCYtU', 'fLexgOxsZu0', '3AtDnEC4zak', 'aqz-KE-bpKQ', 'M7lc1UVf-VE', 'ZZ5LpwO-An4', 'yPYZpwSpKmA', 'sNPnbI1arSE', 'OPf0YbXqDm0', 'JRfuAukYTKg', 'hT_nvWreIhg']
async function add(items: { title: string; artist?: string }[]) { for (let i = 0; i < items.length; i++) await lib.addYouTubeTrack({ url: `https://youtu.be/${IDS[i]}`, title: items[i].title, artist: items[i].artist }) }
const MASS = Array.from({ length: 14 }, (_, i) => ({ title: `Mass Beast ${i + 1}`, artist: `Artist ${i % 5}` }))

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); window.location.hash = '#/'; localStorage.clear()
  await useApp.getState().reload(); await usePA.getState().load()
  usePlayer.getState().stop(); useSleep.getState().cancel(); setBackendFactories({ local: fake('local'), youtube: fake('youtube') })
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

const mk = (title: string, extra: Partial<Track> = {}): Track => ({ id: title, kind: 'youtube', title, addedAt: 1, favourite: false, playCount: 0, ...extra })

describe('root cause: the same top-ranked song came first every time', () => {
  it('ten identical "Mass songs podu" requests do not all start with the same song', async () => {
    await add(MASS); const firsts = new Set<string>()
    for (let i = 0; i < 10; i++) { usePlayer.getState().stop(); await say('Mass songs podu'); firsts.add(cur()!) }
    expect(firsts.size).toBeGreaterThan(2)
  })
  it('buildQueue picks among near-equal candidates: different random draws give different first songs, relevance still decides eligibility', () => {
    const all = [...MASS.map((m) => mk(m.title, { artist: m.artist })), mk('Plain Song'), mk('Calm Rain Piano')]
    const firsts = new Set([0.01, 0.3, 0.6, 0.95].map((r) => buildQueue(all, { mode: 'mass', rng: () => r }).tracks[0].title))
    expect(firsts.size).toBeGreaterThan(1)
    for (const r of [0.1, 0.9]) { const q = buildQueue(all, { mode: 'mass', rng: () => r }).tracks.map((t) => t.title); expect(q).not.toContain('Plain Song'); expect(q).not.toContain('Calm Rain Piano') }
  })
  it('a higher-relevance song is not skipped just for randomness (a clearly better match stays in the queue)', () => {
    const all = [mk('Mass Mass Beast Theme', { artist: 'A' }), ...Array.from({ length: 6 }, (_, i) => mk(`Soft mass ${i}`, { artist: `B${i}` }))]
    for (const r of [0.1, 0.5, 0.9]) expect(buildQueue(all, { mode: 'mass', rng: () => r, limit: 4 }).tracks.map((t) => t.title)).toContain('Mass Mass Beast Theme')
  })
})

describe('different requests, different queues', () => {
  it('"Innum mass songs podu" brings songs that were not in the previous queue', async () => {
    await add([...MASS, ...Array.from({ length: 6 }, (_, i) => ({ title: `Power Anthem ${i}`, artist: `P${i}` }))]); await say('Mass songs podu'); const first = titles()
    expect(first.length).toBe(12); const r = await say('Innum mass songs podu'); expect(r.ok).toBe(true)
    const second = titles(); const fresh = second.filter((t) => !first.includes(t)); expect(fresh.length).toBeGreaterThanOrEqual(6)   // 20 matches - 12 previous = 8 unseen ones come first
    expect(second.slice(0, 8).filter((t) => first.includes(t)).length).toBeLessThan(2); expect(new Set(second).size).toBe(second.length)
  })
  it('the song that is playing is not repeated in the next mood queue', async () => {
    await add(MASS); await say('Mass songs podu'); const playing = cur(); await say('Mass songs podu'); expect(titles()).not.toContain(playing)
  })
  it('"Surprise me" gives a varied selection, not a fixed playlist', async () => {
    await add([...MASS.slice(0, 8), { title: 'Calm Rain Piano' }, { title: 'Happy Day' }, { title: 'Sad Tears Alone' }, { title: 'Plain Track' }]); const orders = new Set<string>()
    for (let i = 0; i < 6; i++) { usePlayer.getState().stop(); const r = await say('Surprise me'); expect(r.ok).toBe(true); orders.add(titles().join('|')) }
    expect(orders.size).toBeGreaterThan(1)
  })
  it('feel-good and melody requests use their own songs', async () => {
    await add([{ title: 'Happy Day Smile' }, { title: 'Good Vibes Only' }, { title: 'Sunshine Fun' }, { title: 'Melody of Rain', artist: 'Ilayaraja' }, { title: 'Unplugged Melody' }, { title: 'Soft Melodious Night' }, { title: 'Mass Entry' }])
    await say('Enakku feel-good songs venum'); expect(titles()).toEqual(expect.arrayContaining(['Happy Day Smile', 'Good Vibes Only'])); expect(titles()).not.toContain('Mass Entry')
    usePlayer.getState().stop(); await say('Konjam melody songs play pannu'); expect(titles()).toEqual(expect.arrayContaining(['Melody of Rain', 'Unplugged Melody'])); expect(titles()).not.toContain('Happy Day Smile')
  })
})

describe('recent history, small libraries and missing metadata', () => {
  it('the last 20 played songs are left out when enough alternatives exist', () => {
    const all = Array.from({ length: 30 }, (_, i) => mk(`Mass Song ${i}`, { artist: `A${i}` })); const now = Date.now()
    const history = all.slice(0, 20).map((t, i) => ({ trackId: t.id, at: now - i * 1000 }))
    const q = buildQueue(all, { mode: 'mass', history, rng: () => 0.5, now, limit: 8 }).tracks; expect(q).toHaveLength(8); expect(q.every((t) => !history.some((h) => h.trackId === t.id))).toBe(true)
  })
  it('with too few alternatives the recent songs come back, ranked last, instead of an empty queue', () => {
    const all = Array.from({ length: 6 }, (_, i) => mk(`Mass Song ${i}`, { artist: `A${i}` })); const now = Date.now()
    const q = buildQueue(all, { mode: 'mass', history: all.slice(0, 4).map((t) => ({ trackId: t.id, at: now })), rng: () => 0.5, now })
    expect(q.tracks.length).toBe(6); expect(q.relaxed).toBe(true)
  })
  it('a queue never contains the same song twice, even for duplicate library entries', () => {
    const all = [mk('Mass Hit', { id: 'a', artist: 'X' }), mk('Mass Hit', { id: 'b', artist: 'X' }), mk('Mass Two', { artist: 'Y' })]; const q = buildQueue(all, { mode: 'mass' }).tracks
    expect(q).toHaveLength(2); expect(new Set(q.map((t) => t.id)).size).toBe(2)
  })
  it('a one-song library: says only one song fits, never pretends there are more', async () => {
    await add([{ title: 'Mass Entry Theme' }, { title: 'Plain Track' }]); const r = await say('Mass songs podu')
    expect(r.ok).toBe(true); expect(r.text).toMatch(/only one suitable Mass song/i); expect(titles()).toEqual(['Mass Entry Theme'])
  })
  it('a small library: reports how many fit and names close matches', async () => {
    await add([{ title: 'Mass Entry' }, { title: 'Beast Theme' }, { title: 'Party Night' }, { title: 'Plain Track' }]); const r = await say('Mass songs podu')
    expect(r.ok).toBe(true); expect(r.text).toMatch(/Only \d songs in your library fit/); expect(titles().length).toBeLessThan(5)
  })
  it('no match at all: nothing is queued, close matches or your most-played songs are offered', async () => {
    await add([{ title: 'Calm Rain Piano' }, { title: 'Plain Track' }]); const r = await say('Mass songs podu')
    expect(r.ok).toBe(false); expect(r.text).toMatch(/no suitable Mass songs/i); expect(usePlayer.getState().status).toBe('idle'); expect(usePlayer.getState().queue).toHaveLength(0)
  })
  it('songs with no metadata at all are never claimed as a match and never crash', () => {
    const bare = [mk('x'), mk('Track 01'), mk('', {})]; expect(buildQueue(bare, { mode: 'mass' }).tracks).toEqual([]); expect(classifyTrack(bare[0], 'mass').score).toBe(0)
    expect(buildQueue(bare, { mode: 'surprise' }).tracks.length).toBe(3)   // surprise has no mood to match, so anything real may be offered
  })
  it('uses genre, tags, language and tempo when they exist — not only the title', () => {
    const tagged = mk('Untitled 7', { tags: ['mass'] }); const fast = mk('Untitled 8', { genre: 'dance', bpm: 150 }); const slow = mk('Untitled 9', { bpm: 70 })
    expect(classifyTrack(tagged, 'mass').score).toBeGreaterThan(0); expect(classifyTrack(slow, 'relax').score).toBeGreaterThan(0); expect(classifyTrack(slow, 'mass').score).toBe(0); expect(classifyTrack(fast, 'party').score).toBeGreaterThan(0)
    expect(buildQueue([tagged, slow], { mode: 'mass' }).tracks.map((t) => t.title)).toEqual(['Untitled 7'])
  })
  it('the music library is the only source: every queued track exists in the library', async () => {
    await add(MASS); await say('Mass songs podu'); const lib0 = new Set((await lib.listTracks()).map((t) => t.id)); expect(usePlayer.getState().queue.every((t) => lib0.has(t.id))).toBe(true)
  })
})

describe('learning from feedback', () => {
  it('understands the feedback phrases', () => {
    expect(parseDj('Idhu mass song illa')).toMatchObject({ kind: 'feedback', verdict: 'no', mode: 'mass' }); expect(parseDj('this is not a mass song')).toMatchObject({ kind: 'feedback', verdict: 'no', mode: 'mass' })
    expect(parseDj('Indha song super, idhu maari songs podu')).toMatchObject({ kind: 'similar', praise: true }); expect(parseDj('Innum mass songs podu')).toMatchObject({ kind: 'mood', mode: 'mass', fresh: true })
    expect(parseDj('Surprise me')).toMatchObject({ kind: 'mood', mode: 'surprise' })
  })
  it('"Idhu mass song illa" saves the correction, skips the song, and it is never picked for Mass again', async () => {
    await add(MASS); await say('Mass songs podu'); const bad = cur()!; const r = await say('Idhu mass song illa')
    expect(r.ok).toBe(true); expect(r.text).toMatch(/won’t be picked for Mass again/); expect(cur()).not.toBe(bad)
    const saved = (await lib.listTracks()).find((t) => t.title === bad)!; expect(saved.userMoods).toEqual({ mass: 'no' })           // stored in the library database
    for (let i = 0; i < 5; i++) { usePlayer.getState().stop(); await say('Mass songs podu'); expect(titles()).not.toContain(bad) }
    expect(buildQueue(await lib.listTracks(), { mode: 'party' }).tracks.map((t) => t.title)).toEqual([])   // the correction is per mood, other moods are unaffected
  })
  it('without anything playing it asks which song instead of guessing', async () => { await add(MASS); const r = await say('Idhu mass song illa'); expect(r.ok).toBe(false); expect(r.text).toMatch(/Nothing is playing/) })
  it('a user can mark a song as suitable, and it then qualifies even without mood words', async () => {
    await add([{ title: 'Plain Track' }, { title: 'Mass Beast' }]); await say('Mass songs podu'); const r = await say('Play Plain Track'); void r
    const t = (await lib.listTracks()).find((x) => x.title === 'Plain Track')!; await lib.putTrack({ ...t, userMoods: { mass: 'yes' } })
    usePlayer.getState().stop(); await say('Mass songs podu'); expect(titles()).toContain('Plain Track')
  })
  it('"Indha song super, idhu maari songs podu" uses the playing song as the reference and queues similar library songs next', async () => {
    await add([{ title: 'Mass Entry', artist: 'Anirudh' }, { title: 'Vaathi Coming', artist: 'Anirudh' }, { title: 'Beast Theme', artist: 'Anirudh' }, { title: 'Calm Rain Piano', artist: 'Soft Keys' }, { title: 'Plain Track', artist: 'Nobody' }])
    await say('Mass songs podu'); const ref = cur()!; const r = await say('Indha song super, idhu maari songs podu'); expect(r.ok).toBe(true); expect(r.text).toMatch(/Queued \d+ songs? like/)
    const s = usePlayer.getState(); const next = s.queue[s.index + 1]; expect(next.artist).toBe('Anirudh'); expect(next.title).not.toBe(ref); expect(titles()).not.toContain('Plain Track')
  })
  it('similar songs: nothing in common means an honest "no match", not a random queue', async () => {
    await add([{ title: 'Plain Track', artist: 'Nobody' }, { title: 'Another Thing', artist: 'Someone' }]); await lib.listTracks().then((t) => usePlayer.getState().playTracks([t[0]], 0))
    const r = await say('Indha song super, idhu maari songs podu'); expect(r.ok).toBe(false); expect(r.text).toMatch(/shares nothing|couldn’t find anything/)
    expect(similarTracks([mk('A', { artist: 'X' }), mk('B', { artist: 'Y' })], mk('Ref', { artist: 'Z' }))).toEqual([])
  })
  it('the previous queue is remembered for "innum", and the session mood survives', async () => { await add(MASS); await say('Mass songs podu'); const d = getDj()!; expect(d.mode).toBe('mass'); expect(d.lastIds!.length).toBe(12) })
})
