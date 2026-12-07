import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import * as lib from '@/music/library'
import { setBackendFactories, usePlayer } from '@/music/player'
import type { Backend, Handlers } from '@/music/backends'
import { classifyTrack, songInfo, type Mode } from '@/music/mood'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import type { Track } from '@/db/types'

// Upload-style titles as people really save them. The expected moods come from the words in each song name, never from film or actor names.
const LIBRARY = [
  'Yaanji Video Song | Vikram Vedha | Madhavan, Vijay Sethupathi', 'Master - Andha Kanna Paathaakaa Video | Thalapathy Vijay', 'Leo - Anbenum Lyric Video', 'Beast - Official Trailer BGM',
  'Aaluma Kuthu Video Song | Vedalam', 'Rowdy Entry Anthem', 'Mass Love Melody', 'Unplugged Melody of Rain', 'Kannana Kanne Sad Version | Tears', 'Happy Smile Song', 'Gym Power Workout Mix', 'Vaseegara',
]
const IDS = ['dQw4w9WgXcQ', '9bZkp7q19f0', 'kJQP7kiw5Fk', 'oHg5SJYRHA0', 'fJ9rUzIMcZQ', 'hTWKbfoikeg', 'JGwWNGJdvx8', 'RgKAFK5djSk', 'CevxZvSJLk8', 'e-ABhgiw1Q4', 'YQHsXMglC9A', '60ItHLz5WEA']
const fake = (kind: 'local' | 'youtube') => (h: Handlers): Backend => ({ kind, async load() {}, async play() { h.state('playing') }, pause() { h.state('paused') }, seek() {}, setVolume() {}, release() {} })
const say = (t: string) => handleMessage(t, { now: new Date(2026, 11, 7, 20) })
const names = () => usePlayer.getState().queue.map((t) => songInfo(t).title).sort()
const mk = (title: string, extra: Partial<Track> = {}): Track => ({ id: title, kind: 'youtube', title, addedAt: 1, favourite: false, playCount: 0, ...extra })

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); window.location.hash = '#/'; localStorage.clear()
  await useApp.getState().reload(); await usePA.getState().load(); usePlayer.getState().stop(); setBackendFactories({ local: fake('local'), youtube: fake('youtube') })
  for (let i = 0; i < LIBRARY.length; i++) await lib.addYouTubeTrack({ url: `https://youtu.be/${IDS[i]}`, title: LIBRARY[i] })
})

describe('mood requests pick songs by what the song is, not by film or actor', () => {
  it.each([
    ['Mass song podu', ['Aaluma Kuthu', 'Rowdy Entry Anthem']],
    ['Melody songs podu', ['Unplugged Melody of Rain']],     // “Mass Love Melody” contradicts itself, so it is in neither
    ['Feel good songs podu', ['Happy Smile Song']],
    ['Kuthu songs podu', ['Aaluma Kuthu']],
    ['Workout songs podu', ['Gym Power Workout Mix']],
    ['Sad songs podu', ['Kannana Kanne Sad Version']],
  ])('%s', async (ask, want) => { const r = await say(ask); expect(r.ok, r.text).toBe(true); expect(names()).toEqual(want) })

  it('a film or actor name, or the album, is never Mass evidence', () => {
    for (const t of [mk('Yaanji', { album: 'Vikram Vedha' }), mk('Thalapathy Vijay Beast Leo Master Jailer'), mk('Untitled', { album: 'Mass Hits' })]) expect(classifyTrack(t, 'mass').score, t.title).toBe(0)
  })
  it('reads the song name out of an upload title', () => {
    expect(songInfo({ title: 'Master - Vaathi Coming Video | Thalapathy Vijay' })).toEqual({ title: 'Vaathi Coming', movie: 'Master' })
    expect(songInfo({ title: 'Yaanji Video Song | Vikram Vedha' }).title).toBe('Yaanji')
    expect(songInfo({ title: 'Sad Song' }).title).toBe('Sad Song')
  })
  it('your feedback teaches it, both ways, and is saved', async () => {
    await say('Play Vaseegara'); const yes = await say('Indha song mass-ah irukku'); expect(yes.ok, yes.text).toBe(true)
    usePlayer.getState().stop(); await say('Mass song podu'); expect(names()).toContain('Vaseegara')
    await say('Play Vaseegara'); await say('Idhu mass song illa'); usePlayer.getState().stop(); await say('Mass song podu'); expect(names()).not.toContain('Vaseegara')
  })
  it('nothing suitable: says so, explains how to teach it, plays nothing', async () => {
    const r = await say('Devotional songs podu'); expect(r.ok).toBe(false); expect(r.text).toMatch(/no suitable Devotional songs.*teach me/s); expect(usePlayer.getState().queue).toEqual([])
  })
  it('a melody you confirmed never enters a Mass queue', () => {
    const m: Mode = 'mass'; expect(classifyTrack(mk('Power Song', { userMoods: { melody: 'yes' } }), m).score).toBe(0)
  })
})
