import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import * as lib from '@/music/library'
import { setBackendFactories, usePlayer } from '@/music/player'
import type { Backend, Handlers } from '@/music/backends'
import { MODE_LIST, buildQueue, type Mode } from '@/music/mood'
import { diagnose, misses } from '@/music/diagnostics'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { parseDj } from './nlp/musicDj'
import type { Track } from '@/db/types'

type M = Exclude<Mode, 'surprise'>
/** Made-up song names (not the owner's library). Each mood's songs say what they are in their own name. */
const OWN: Record<M, string[]> = {
  feelgood: ['Happy Morning', 'Good Vibes Today'], mass: ['Theri Beat', 'Gethu Walk'], melody: ['Quiet Melody', 'Unplugged Evening'], romantic: ['Kadhal Mazhai', 'Valentine Letter'],
  sad: ['Tears at Dusk', 'Sogam Song'], relax: ['Peaceful River', 'Soothing Waves'], sleep: ['Bedtime Lullaby', 'Thalattu Night'], workout: ['Gym Cardio Drive Hard', 'Warrior Training'],
  focus: ['Study Concentration', 'Deep Work Lofi'], party: ['Club Disco Night', 'Dancefloor Groove'], kuthu: ['Gaana Dappankuthu', 'Local Kuthu'], folk: ['Naattupura Paattu', 'Village Folk Tale'],
  motivation: ['Never Give Up', 'Vetri Motivation'], travel: ['Highway Journey', 'Road Trip Diary'], devotional: ['Murugan Bhajan', 'Amman Suprabhatam'], nostalgia: ['Golden Retro 80s', 'Vintage Classic'],
  instrumental: ['Flute Instrumental', 'Veena Karaoke'],
}
const all: Track[] = [...Object.values(OWN).flat(), 'Plain Track', 'Vikram Vedha Theme Scene'].map((title) => ({ id: title, kind: 'youtube', title, addedAt: 1, favourite: false, playCount: 0 }))
/** Songs that may legitimately appear in a second mood, reviewed by hand. */
const ALSO: Partial<Record<M, string[]>> = {
  mass: ['Local Kuthu'], party: ['Local Kuthu'], workout: [], melody: [], romantic: [], relax: ['Deep Work Lofi'], sleep: [], focus: ['Flute Instrumental'],
  travel: ['Gym Cardio Drive Hard'], instrumental: [], motivation: ['Warrior Training'],
}
const queue = (m: M, rng = 0.5) => buildQueue(all, { mode: m, limit: 20, rng: () => rng }).tracks.map((t) => t.title)

describe.each(MODE_LIST.filter((m) => m !== 'surprise') as M[])('%s', (m) => {
  it('returns its own songs, nothing foreign, no duplicates, across ten draws', () => {
    for (let i = 0; i < 10; i++) {
      const q = queue(m, i / 10)
      expect(q).toEqual(expect.arrayContaining(OWN[m]))
      expect(q.filter((t) => !OWN[m].includes(t) && !(ALSO[m] ?? []).includes(t))).toEqual([])
      expect(new Set(q).size).toBe(q.length)
    }
  })
  it('empty library gives nothing, a one-song match gives exactly one', () => {
    expect(buildQueue([], { mode: m }).tracks).toEqual([])
    expect(buildQueue(all.filter((t) => t.title === OWN[m][0] || t.title === 'Plain Track'), { mode: m }).tracks.map((t) => t.title)).toEqual([OWN[m][0]])
  })
})

describe('asking in English, Tamil and Thanglish', () => {
  it.each([
    ['Mass songs podu', 'mass'], ['Play some mass songs', 'mass'], ['I want energetic Tamil songs', 'mass'], ['Give me powerful songs', 'mass'], ['மாஸ் பாட்டு போடு', 'mass'],
    ['melody songs kudu', 'melody'], ['play love songs', 'romantic'], ['kuthu songs podu', 'kuthu'], ['folk songs venum', 'folk'], ['motivational songs play pannu', 'motivation'], ['vibe songs podu', 'feelgood'],
    ['devotional songs podu', 'devotional'], ['party songs venum', 'party'], ['instrumental music play pannu', 'instrumental'], ['travel songs podu', 'travel'], ['sleep songs podu', 'sleep'],
  ])('%s', (q, mode) => expect(parseDj(q)).toMatchObject({ kind: 'mood', mode }))
  it.each([
    ['This is not a mass song', { kind: 'feedback', verdict: 'no', mode: 'mass' }], ['This is a melody song', { kind: 'feedback', verdict: 'yes', mode: 'melody' }],
    ['This song is perfect for workout', { kind: 'feedback', verdict: 'yes', mode: 'workout' }], ['Give me more songs like this', { kind: 'similar' }], ["Don't play this song again", { kind: 'block' }],
    ['Innum mass songs podu', { kind: 'mood', mode: 'mass', fresh: true }], ['Indha mood-ku vera songs kudu', { kind: 'continue' }], ['More', { kind: 'continue' }], ['Next', { kind: 'skip' }],
    ['Different songs', { kind: 'continue' }], ['Same mood', { kind: 'continue' }], ['Not this type', { kind: 'feedback', verdict: 'no' }], ['Play something softer', { kind: 'boost', boost: 'calmer' }],
  ])('%s', (q, want) => expect(parseDj(q)).toMatchObject(want))
})

describe('with the real app', () => {
  const fake = (kind: 'local' | 'youtube') => (h: Handlers): Backend => ({ kind, async load() {}, async play() { h.state('playing') }, pause() { h.state('paused') }, seek() {}, setVolume() {}, release() {} })
  const say = (t: string) => handleMessage(t, { now: new Date(2026, 11, 7, 20) })
  beforeEach(async () => {
    await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); localStorage.clear()
    await useApp.getState().reload(); await usePA.getState().load(); usePlayer.getState().stop(); setBackendFactories({ local: fake('local'), youtube: fake('youtube') })
    const ids = ['dQw4w9WgXcQ', '9bZkp7q19f0', 'kJQP7kiw5Fk']
    for (const [i, title] of ['Theri Beat', 'Gethu Walk', 'Quiet Melody'].entries()) await lib.addYouTubeTrack({ url: `https://youtu.be/${ids[i]}`, title })
  })
  it('"don’t play this again" keeps it out of every later queue', async () => {
    await say('Mass songs podu'); const bad = usePlayer.getState().current()!.title; const r = await say("Don't play this song again"); expect(r.ok, r.text).toBe(true)
    usePlayer.getState().stop(); await say('Mass songs podu'); expect(usePlayer.getState().queue.map((t) => t.title)).not.toContain(bad)
    expect(diagnose(await lib.listTracks()).corrections.join()).toMatch(/never recommend/)
  })
  it('a request nothing matches is noted for diagnostics', async () => { await say('Devotional songs podu'); expect(misses()[0]).toMatchObject({ mode: 'devotional', library: 3 }) })
})
