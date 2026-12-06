import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import * as lib from '@/music/library'
import { setBackendFactories, usePlayer } from '@/music/player'
import type { Backend, Handlers } from '@/music/backends'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from './context'
import { handleMessage, setPreprocessor } from './dialogue'
import { parseMusic } from './nlp/music'
import { setNavigator } from './nav'

const NOW = new Date(2026, 11, 6, 12, 0, 0)
const ID = 'dQw4w9WgXcQ'
let log: string[] = []
const fake = (kind: 'local' | 'youtube') => (h: Handlers): Backend => ({ kind, async load(t) { log.push(`${kind}:load:${t.title}`) }, async play() { log.push(`${kind}:play`); h.state('playing') }, pause() { log.push(`${kind}:pause`); h.state('paused') }, seek() {}, setVolume(v) { log.push(`vol:${v}`) }, release() {} })
const audio = (name: string) => new File([new Uint8Array(64).fill(1)], name, { type: 'audio/mpeg' })

describe('music phrases', () => {
  const cmd = (s: string) => parseMusic(s, NOW)
  it.each([
    ['Play my favourite music', 'playMusic', { mode: 'favourites' }], ['play my favorites', 'playMusic', { mode: 'favourites' }],
    ['Play my offline music', 'playMusic', { mode: 'offline' }], ['Pause music', 'pauseMusic', {}], ['pause the song', 'pauseMusic', {}], ['Resume the music', 'resumeMusic', {}],
    ['Next song', 'nextTrack', {}], ['skip this track', 'nextTrack', {}], ['previous song', 'previousTrack', {}], ['stop the music', 'stopMusic', {}],
    ['Add this song to my favourites', 'favouriteCurrentTrack', {}], ['Create a focus playlist', 'createMusicPlaylist', { name: 'Focus' }], ['create a playlist called Road Trip', 'createMusicPlaylist', { name: 'Road Trip' }],
    ['add this song to my focus playlist', 'addCurrentToPlaylist', { playlist: 'focus' }], ['play my focus playlist', 'playMusic', { mode: 'playlist', playlist: 'focus' }],
    ['volume 40', 'setMusicVolume', { percent: 40 }], ['what is playing', 'getNowPlaying', {}], ['play some music', 'playMusic', { mode: 'all' }], ['play the song Aurora', 'playMusic', { mode: 'search', query: 'aurora' }],
  ])('%s → %s', (text, action, params) => { const c = cmd(text); expect(c?.action).toBe(action); expect(c?.params).toMatchObject(params) })
  it('"the song I added yesterday" uses yesterday’s date range', () => {
    const c = cmd('Play the song I added yesterday')!; expect(c.action).toBe('playMusic'); expect(c.params.mode).toBe('added')
    expect(new Date(c.params.from as number).getDate()).toBe(5); expect(new Date(c.params.to as number).getDate()).toBe(6)
  })
  it('recognises a pasted YouTube link and rejects other links', () => {
    expect(cmd(`add https://youtu.be/${ID} called My Song`)).toMatchObject({ action: 'addYouTubeLink', params: { title: 'My Song' } })
    expect(cmd('add https://example.com/video called x')).toBeNull()
  })
  it('does not steal chess, task or game requests', () => {
    for (const s of ["Let's play chess", 'Play Sudoku', 'Open Sudoku', 'Remind me to play music tomorrow at 10 AM', 'You play Black', 'show my tasks', 'Create a note about my project', 'pause', 'undo', 'e4'])
      expect(parseMusic(s, NOW), s).toBeNull()
  })
})

describe('assistant controls the real music player', () => {
  beforeEach(async () => {
    await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); window.location.hash = '#/'
    await useApp.getState().reload(); await usePA.getState().load()
    setNavigator((to) => { window.location.hash = `#${to}` })
    usePlayer.getState().stop(); log = []; setBackendFactories({ local: fake('local'), youtube: fake('youtube') })
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  })

  it('"play the song" asks which one, lists the songs, and plays the one you name, number or pick', async () => {
    for (const n of ['Aurora', 'Blue Hour', 'Calm Piano']) await lib.addYouTubeTrack({ url: `https://youtu.be/${n === 'Aurora' ? ID : n === 'Blue Hour' ? '9bZkp7q19f0' : 'kJQP7kiw5Fk'}`, title: n })
    const q = await handleMessage('play the song', { now: NOW })
    expect(q.text).toMatch(/Which song/); expect(q.text).toMatch(/1\. /); expect(q.chips).toContain('Play all'); expect(usePlayer.getState().status).toBe('idle')
    const byName = await handleMessage('blue hour', { now: NOW })
    expect(byName.ok).toBe(true); expect(usePlayer.getState().queue.map((t) => t.title)).toEqual(['Blue Hour'])
    usePlayer.getState().stop()
    await handleMessage('play a song', { now: NOW }); const lines = (await handleMessage('hmm', { now: NOW })).text   // unknown answer keeps the question open
    expect(lines).toMatch(/couldn’t find/)
    const byNum = await handleMessage('2', { now: NOW }); expect(byNum.ok).toBe(true); expect(usePlayer.getState().queue).toHaveLength(1)
    usePlayer.getState().stop()
    await handleMessage('play song', { now: NOW }); await handleMessage('play all', { now: NOW }); expect(usePlayer.getState().queue).toHaveLength(3)
    usePlayer.getState().stop()
    await handleMessage('play the song', { now: NOW }); expect((await handleMessage('cancel', { now: NOW })).text).toMatch(/won’t play/); expect(usePlayer.getState().status).toBe('idle')
  })
  it('asks you to add a song when the library is empty', async () => {
    expect((await handleMessage('play the song', { now: NOW })).text).toMatch(/library is empty/)
  })
  it('"Play my favourite music" queues only favourites and really plays', async () => {
    const a = await lib.addYouTubeTrack({ url: `https://youtu.be/${ID}`, title: 'Fav one' }); const b = await lib.importLocalFile(audio('plain.mp3'), { probe: false }); if (!a.ok || !b.ok) throw new Error('setup')
    await lib.toggleFavourite(a.value.id)
    const r = await handleMessage('Play my favourite music', { now: NOW })
    expect(r.ok).toBe(true); expect(usePlayer.getState().status).toBe('playing'); expect(usePlayer.getState().queue.map((t) => t.title)).toEqual(['Fav one']); expect(log).toContain('youtube:play')
  })
  it('says honestly when there are no favourites', async () => {
    await lib.importLocalFile(audio('plain.mp3'), { probe: false }); const r = await handleMessage('Play my favourite music', { now: NOW })
    expect(r.ok).toBe(false); expect(r.text).toMatch(/no favourite/i); expect(usePlayer.getState().status).toBe('idle')
  })
  it('"Play the song I added yesterday" picks by the real added date', async () => {
    const old = await lib.importLocalFile(audio('old.mp3'), { probe: false }); const fresh = await lib.importLocalFile(audio('fresh.mp3'), { probe: false }); if (!old.ok || !fresh.ok) throw new Error('setup')
    await lib.putTrack({ ...old.value, addedAt: new Date(2026, 11, 5, 15).getTime() })
    const r = await handleMessage('Play the song I added yesterday', { now: NOW })
    expect(r.ok).toBe(true); expect(usePlayer.getState().current()!.title).toBe('old')
    const none = await handleMessage('Play the song I added last week', { now: new Date(2027, 5, 1) }); expect(none.ok).toBe(false)
  })
  it('"Pause music" and "Resume the music" change the real playback state', async () => {
    await lib.importLocalFile(audio('a.mp3'), { probe: false }); await handleMessage('play some music', { now: NOW })
    await handleMessage('Pause music', { now: NOW }); expect(usePlayer.getState().status).toBe('paused'); expect(log).toContain('local:pause')
    await handleMessage('Resume the music', { now: NOW }); expect(usePlayer.getState().status).toBe('playing')
    expect((await handleMessage('Pause music', { now: NOW })).ok).toBe(true)
  })
  it('does not claim to pause when nothing is playing', async () => { const r = await handleMessage('Pause music', { now: NOW }); expect(r.ok).toBe(false); expect(r.text).toMatch(/nothing is playing/i) })
  it('"Create a focus playlist" stores a real playlist', async () => {
    const r = await handleMessage('Create a focus playlist', { now: NOW }); expect(r.ok).toBe(true)
    expect((await lib.listPlaylists()).map((p) => p.name)).toEqual(['Focus'])
    expect((await handleMessage('Create a focus playlist', { now: NOW })).text).toMatch(/already have/)
  })
  it('"Add this song to my favourites" updates the track that is playing', async () => {
    const t = await lib.importLocalFile(audio('a.mp3'), { probe: false }); if (!t.ok) throw new Error('setup')
    expect((await handleMessage('Add this song to my favourites', { now: NOW })).ok).toBe(false)                    // nothing playing → honest failure
    await handleMessage('play some music', { now: NOW }); const r = await handleMessage('Add this song to my favourites', { now: NOW })
    expect(r.ok).toBe(true); expect((await lib.getTrack(t.value.id))!.favourite).toBe(true)
    await handleMessage('Create a focus playlist', { now: NOW }); const a = await handleMessage('add this song to my focus playlist', { now: NOW })
    expect(a.ok).toBe(true); expect((await lib.listPlaylists())[0].trackIds).toContain(t.value.id)
  })
  it('"Play my offline music" plays only imported audio and works with no network', async () => {
    await lib.addYouTubeTrack({ url: `https://youtu.be/${ID}`, title: 'Online only' }); await lib.importLocalFile(audio('mine.mp3'), { probe: false })
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const r = await handleMessage('Play my offline music', { now: NOW }); expect(r.ok).toBe(true)
    expect(usePlayer.getState().queue.map((t) => t.title)).toEqual(['mine']); expect(log.some((l) => l.startsWith('youtube'))).toBe(false)
  })
  it('refuses YouTube-only playback while offline instead of pretending', async () => {
    await lib.addYouTubeTrack({ url: `https://youtu.be/${ID}`, title: 'Online only' }); Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const r = await handleMessage('play some music', { now: NOW }); expect(r.ok).toBe(false); expect(r.text).toMatch(/offline/i)
  })
  it('saves a pasted YouTube link; rejects a bad one', async () => {
    const r = await handleMessage(`add https://youtu.be/${ID} called Calm Piano`, { now: NOW }); expect(r.ok).toBe(true)
    expect((await lib.listTracks())[0]).toMatchObject({ title: 'Calm Piano', ytVideoId: ID })
    const bad = await handleMessage('add https://youtube.com/watch?v=short', { now: NOW }); expect(bad.ok).toBe(false)
  })
  it('opens the Music screen through the router', async () => { await handleMessage('open my music', { now: NOW }); expect(window.location.hash).toBe('#/music') })
})
