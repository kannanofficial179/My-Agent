import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { closeDb } from '@/db/db'
import type { Playlist, Track } from '@/db/types'
import type { Backend, Handlers } from '@/music/backends'
import * as lib from '@/music/library'
import { setBackendFactories, usePlayer } from '@/music/player'
import Music from '@/pages/Music'
import Notes from '@/pages/Notes'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import * as video from '@/streaming/library'
import { useVideo } from '@/streaming/player'
import { dropContextCache } from '../context'
import { handleMessage, setPreprocessor } from '../dialogue'
import { setNavigator } from '../nav'
import { clearPage, pageContext, publishPage, rememberOpen, withdrawPage } from './context'

const fake = (kind: 'local' | 'youtube') => (h: Handlers): Backend => ({ kind, async load() {}, async play() { h.state('playing') }, pause() { h.state('paused') }, seek() {}, setVolume() {}, release() {} })
const song = (id: string, title: string, extra: Partial<Track> = {}): Track => ({ id, title, kind: 'youtube', ytVideoId: `${id}00000000000`.slice(0, 11), favourite: false, addedAt: 1, playCount: 0, ...extra })
const list = (id: string, name: string, trackIds: string[] = [], extra: Partial<Playlist> = {}): Playlist => ({ id, name, trackIds, favourite: false, createdAt: 1, updatedAt: 1, ...extra })
const ids = async (id: string) => (await lib.getPlaylist(id))!.trackIds
const on = (hash: string) => { window.location.hash = `#${hash}` }
const open = async (id: string, selected?: Track) => {
  const p = (await lib.getPlaylist(id))!
  on('/music?tab=playlists')
  publishPage('music', { entity: { type: 'playlist', id, name: p.name }, selected: selected && { type: 'song', id: selected.id, name: selected.title }, workflow: 'playlist-management' })
}
const ask = (text: string) => handleMessage(text)

beforeEach(async () => {
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); clearPage(); sessionStorage.clear(); setPreprocessor(null); on('/')
  await useApp.getState().reload(); await usePA.getState().load()
  setNavigator((to) => on(to))
  usePlayer.getState().stop(); setBackendFactories({ local: fake('local'), youtube: fake('youtube') })
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  for (const t of [song('apt', 'APT.', { artist: 'Rose & Bruno Mars' }), song('adada', 'Adada Mazhaida', { artist: 'Rahul Nambiar', album: 'Paiyaa', composer: 'Yuvan Shankar Raja' }), song('thuli', 'Thuli Thuli', { artist: 'Haricharan', album: 'Paiyaa', composer: 'Yuvan Shankar Raja' }), song('other', 'Munbe Vaa', { artist: 'Shreya Ghoshal' }), song('yuvan', 'Oru Kal Oru Kannadi', { composer: 'Yuvan Shankar Raja' })]) await lib.putTrack(t)
  await lib.putPlaylist(list('p-paiyaa', 'Paiyaa', ['adada']))
  await lib.putPlaylist(list('p-drive', 'Drive', ['other']))
  // the film's soundtrack as the app saves it: one track with a source on this device, one without
  await lib.putPlaylist(list('f-paiyaa', 'Paiyaa – Original Soundtrack', ['adada', 'thuli'], { kind: 'movie', entity: 'Paiyaa', wiki: 'Paiyaa (film)', expected: [{ title: 'Adada Mazhaida', trackId: 'adada' }, { title: 'Thuli Thuli', trackId: 'thuli' }, { title: 'En Kadhal Solla' }] }))
})

describe('page context', () => {
  it('describes the open item by its stored id, and drops it when the screen closes', async () => {
    await open('p-paiyaa')
    expect(pageContext()).toMatchObject({ module: 'music', page: 'playlist-detail', entityType: 'playlist', entityId: 'p-paiyaa', entityName: 'Paiyaa', currentWorkflow: 'playlist-management' })
    expect(pageContext().availableActions).toContain('add-song')
    withdrawPage('music')
    expect(pageContext().entityId).toBeUndefined()
    on('/progress'); expect(pageContext()).toMatchObject({ module: 'progress' })
    on('/something-new'); expect(pageContext()).toMatchObject({ module: 'something-new' })
  })
})

describe('music, about the playlist on screen', () => {
  it('1. adds APT to the open playlist, once', async () => {
    await open('p-paiyaa')
    const r = await ask('Add APT song to this playlist')
    expect(r.ok).toBe(true); expect(r.text).toMatch(/Added “APT\.” to “Paiyaa”/)
    expect(await ids('p-paiyaa')).toEqual(['adada', 'apt'])
    expect((await ask('add apt to this playlist')).text).toMatch(/already in/)
    expect(await ids('p-paiyaa')).toEqual(['adada', 'apt'])
  })
  it('reads "apt songs" as the songs that fit: a playlist named after a film gets that film’s songs', async () => {
    // the playlist already holds one of them, as a different upload
    await lib.putTrack(song('mine', 'Paiya - En Kadhal Solla Video | Karthi, Tamannah | Yuvan Shankar Raja', { artist: 'SonyMusicSouth' }))
    await lib.putPlaylist(list('p-paiyaa', 'Paiyaa', ['mine']))
    await open('p-paiyaa')
    const r = await ask('add apt songs to this playlist')
    expect(r.text).toMatch(/Added 2: “Adada Mazhaida”, “Thuli Thuli”/); expect(r.text).toMatch(/Already there: “En Kadhal Solla”/)
    expect(await ids('p-paiyaa')).toEqual(['mine', 'adada', 'thuli'])
    expect(await ids('p-paiyaa')).not.toContain('apt')
    await open('p-drive')
    expect((await ask('add related songs')).text).toMatch(/Is “Drive” a film\?/)          // nothing says it is: ask first
    await ask('no')
    expect(await ids('p-drive')).toEqual(['other'])
  })
  it('keeps the thread: also, and, too, it, them, what did you add', async () => {
    await open('p-paiyaa')
    await ask('add thuli thuli to this playlist')
    await ask('also munbe vaa'); await ask('add apt too')
    expect(await ids('p-paiyaa')).toEqual(['adada', 'thuli', 'other', 'apt'])
    expect((await ask('what did you add')).text).toMatch(/APT/)
    await ask('remove it')
    expect(await ids('p-paiyaa')).toEqual(['adada', 'thuli', 'other'])
    await ask('add it again')
    expect(await ids('p-paiyaa')).toEqual(['adada', 'thuli', 'other', 'apt'])
    await ask('remove them')
    expect(await ids('p-paiyaa')).toEqual(['adada', 'thuli', 'other'])
    expect((await ask('add the remaining')).text).toMatch(/Paiyaa soundtrack/)              // a playlist of your own, read by its name
  })
  it('"play it" after pasting a link plays that song, and "add it here" adds it', async () => {
    on('/')
    await ask('add https://youtu.be/dQw4w9WgXcQ called Nee Kidaithai')
    const r = await ask('play it')
    expect(r.ok).toBe(true)
    expect(usePlayer.getState().queue.map((t) => t.title)).toEqual(['Nee Kidaithai'])
    await open('p-drive'); await ask('add it here')
    expect((await ids('p-drive')).length).toBe(2)
  })
  it('takes a name as the answer to "which one"', async () => {
    await lib.putTrack(song('m1', 'Paiya - En Kadhal Solla Video')); await lib.putTrack(song('m2', 'Mama Paiya Video Song'))
    await open('p-drive'); await ask('add paiya to this playlist')
    await ask('the mama one')
    expect(await ids('p-drive')).toEqual(['other', 'm2'])
  })
  it('takes "1 and 2" as two choices, not a sum', async () => {
    await lib.putTrack(song('m1', 'Paiya - En Kadhal Solla Video')); await lib.putTrack(song('m2', 'Mama Paiya Video Song'))
    await open('p-drive')
    expect((await ask('add paiya to this playlist')).text).toMatch(/Which one/)
    const r = await ask('1 and 2')
    expect(r.text).not.toMatch(/=/)
    expect((await ids('p-drive')).length).toBe(3)
  })
  it('2. adds only the missing, playable soundtrack songs and lists the rest', async () => {
    await open('p-paiyaa')
    const r = await ask('Add Paiyaa movie songs to this playlist')
    expect(r.text).toMatch(/Added 1: “Thuli Thuli”/); expect(r.text).toMatch(/Already there: “Adada Mazhaida”/); expect(r.text).toMatch(/Not available: “En Kadhal Solla”/)
    expect(await ids('p-paiyaa')).toEqual(['adada', 'thuli'])
  })
  it('3, 4 and 12. follows the playlist on screen, never the one talked about before', async () => {
    await open('p-paiyaa'); await ask('add apt to this playlist')
    await open('p-drive')
    await ask('add Thuli Thuli to this playlist')
    expect(await ids('p-drive')).toEqual(['other', 'thuli'])
    expect(await ids('p-paiyaa')).toEqual(['adada', 'apt'])
  })
  it('5. keeps an unfinished question and its target across a refresh, and 6. across other screens', async () => {
    await lib.putTrack(song('apt2', 'APT (Remix)'))
    await lib.putTrack(song('apt3', 'APT (Live)'))
    await lib.updateTrack('apt', { title: 'APT (Original)' })
    await open('p-paiyaa')
    const r = await ask('add APT to this playlist')
    expect(r.text).toMatch(/Which one/)
    dropContextCache(); clearPage(); on('/notes')                             // refreshed, then elsewhere
    await ask('1')
    expect((await ids('p-paiyaa')).length).toBe(2)
    expect(await ids('p-drive')).toEqual(['other'])
  })
  it('7. removes the selected song only, and asks when none is selected', async () => {
    await lib.addToPlaylist('p-paiyaa', ['apt'])
    await open('p-paiyaa')
    expect((await ask('remove this song')).text).toMatch(/Which song/)
    expect(await ids('p-paiyaa')).toEqual(['adada', 'apt'])
    await open('p-paiyaa', (await lib.getTrack('apt'))!)
    await ask('Remove this song')
    expect(await ids('p-paiyaa')).toEqual(['adada'])
    expect(await lib.getTrack('apt')).toBeTruthy()
  })
  it('8. "add it here" and "do the same" refer to what was just handled', async () => {
    await open('p-paiyaa'); await ask('add apt to this playlist')
    await open('p-drive'); await ask('add it here')
    expect(await ids('p-drive')).toEqual(['other', 'apt'])
    await lib.putPlaylist(list('p-new', 'New one'))
    await open('p-new'); await ask('do the same')
    expect(await ids('p-new')).toEqual(['apt'])
  })
  it('9. asks instead of guessing when nothing says which playlist', async () => {
    on('/notes')
    expect((await ask('add apt to this playlist')).text).toMatch(/Which playlist/)
    expect(await ids('p-paiyaa')).toEqual(['adada'])
  })
  it('a name you say beats the page', async () => {
    await open('p-paiyaa')
    await ask('add apt to my drive playlist')
    expect(await ids('p-drive')).toEqual(['other', 'apt']); expect(await ids('p-paiyaa')).toEqual(['adada'])
  })
  it('plays only when asked, and makes a similar playlist from shared people', async () => {
    await open('p-paiyaa')
    expect(usePlayer.getState().status).toBe('idle')
    await ask('play this playlist')
    expect(usePlayer.getState().queue.map((t) => t.id)).toEqual(['adada'])
    const r = await ask('create a similar playlist')
    expect(r.ok).toBe(true)
    const made = (await lib.listPlaylists()).find((p) => p.name === 'Like Paiyaa')!
    expect([...made.trackIds].sort()).toEqual(['thuli', 'yuvan'])
  })
  it('understands Thanglish', async () => {
    await open('p-paiyaa')
    await ask('intha playlist la APT add pannu')
    expect(await ids('p-paiyaa')).toEqual(['adada', 'apt'])
  })
  it('reports plays this month without inventing listening time', async () => {
    await lib.logPlay((await lib.getTrack('apt'))!)
    const r = await ask("Show this month's music listening time")
    expect(r.text).toMatch(/1 play of 1 song/); expect(r.text).toMatch(/can’t give listening time/)
  })
})

describe('10. notes, tasks and videos', () => {
  it('appends to the open note, asking for the text when only a description is given', async () => {
    const note = await usePA.getState().addNote({ title: 'Standup', body: 'Monday' })
    const other = await usePA.getState().addNote({ title: 'Other', body: '' })
    on(`/notes?id=${note.id}`); publishPage('note', { entity: { type: 'note', id: note.id, name: 'Standup' } })
    expect((await ask("Add today's meeting points here")).text).toMatch(/What should I add/)
    await ask('Ship the build on Friday')
    await ask('add Call Sam here')
    expect(usePA.getState().notes.find((n) => n.id === note.id)!.body).toBe('Monday\nShip the build on Friday\nCall Sam')
    expect(usePA.getState().notes.find((n) => n.id === other.id)!.body).toBe('')
  })
  it('completes the selected task, and asks which when several are open', async () => {
    const a = await usePA.getState().addTask({ title: 'File taxes' }); const b = await usePA.getState().addTask({ title: 'Buy milk' })
    on('/tasks')
    expect((await ask('mark this as completed')).text).toMatch(/Which task/)
    expect(usePA.getState().tasks.filter((t) => t.done)).toHaveLength(0)
    publishPage('task', { selected: { type: 'task', id: b.id, name: b.title } })
    await ask('Mark this as completed')
    expect(usePA.getState().tasks.find((t) => t.id === b.id)!.done).toBe(true)
    expect(usePA.getState().tasks.find((t) => t.id === a.id)!.done).toBe(false)
  })
  it('adds the open video to the video playlist on screen', async () => {
    await useApp.getState().patchSettings({ streamingEnabled: true })
    const v = await video.saveResult({ id: 'abcdefghijk', title: 'Episode 1' })
    const c = await video.createCollection('Serial', 'serial')
    on('/streaming?tab=serials'); publishPage('collection', { entity: { type: 'collection', id: c.id, name: c.name } })
    useVideo.setState({ video: v })
    expect((await ask('add this video here')).ok).toBe(true)
    expect((await video.getCollection(c.id))!.items.map((i) => i.videoId)).toEqual([v.id])
    await ask('remove this video')
    expect((await video.getCollection(c.id))!.items).toEqual([])
    useVideo.setState({ video: null })
  })
})

describe('the screens publish for real', () => {
  it('11. Music reopens the playlist after a refresh and says which one it is; Notes publishes the open note', async () => {
    rememberOpen('playlist', 'p-paiyaa')
    on('/music')
    const view = render(<MemoryRouter initialEntries={['/music']}><Music /></MemoryRouter>)
    await screen.findByRole('button', { name: 'Playlist options' })
    await waitFor(() => expect(pageContext()).toMatchObject({ entityType: 'playlist', entityId: 'p-paiyaa' }))
    expect(usePlayer.getState().status).toBe('idle')
    view.unmount()
    expect(pageContext().entityId).toBeUndefined()
    const note = await usePA.getState().addNote({ title: 'Hello' })
    await act(async () => { render(<MemoryRouter initialEntries={[`/notes?id=${note.id}`]}><Notes /></MemoryRouter>) })
    expect(pageContext()).toMatchObject({ entityType: 'note', entityId: note.id })
  })
})
