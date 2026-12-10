import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from '@/agent/context'
import { handleMessage, setPreprocessor } from '@/agent/dialogue'
import { songsByComposer, nameKey, soundtrackLink } from './catalogue'
import { isThatSong } from './collections'
import { DAILY_BACKGROUND_SEARCHES, curate, loadState, useCurator } from './curator'
import * as lib from './library'
import { usePlayer } from './player'
import { findFilms } from './soundtrack'

const film = (language: string, composer: string, songs: string[], extra = '') => `{{Infobox film\n| music = ${composer}\n| language = ${language}\n}}\n{{Track listing\n${songs.map((s, i) => `| title${i + 1} = ${s}\n| extra${i + 1} = Sid Sriram`).join('\n')}\n${extra}}}`
// 30 films with 2 songs each by Harris: far more than 20, and more than one page
const HARRIS = Array.from({ length: 30 }, (_, i) => `Film ${String(i).padStart(2, '0')}`)
let pages: Record<string, string> = {}
let composed: Record<string, string[]> = {}
let calls: string[] = []
let fail: 'wiki' | 'quota' | null = null
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
let videos: { id: string; title: string }[] = []

function net(input: RequestInfo | URL) {
  const u = new URL(String(input)); const q = u.searchParams
  calls.push(u.hostname)
  if (u.hostname === 'query.wikidata.org') {
    const query = q.get('query')!
    const who = /wiki\/([^>]+)>/.exec(query)![1]; const size = Number(/LIMIT (\d+)/.exec(query)![1]); const at = Number(/OFFSET (\d+)/.exec(query)![1])
    return Promise.resolve(json({ results: { bindings: (composed[who] ?? []).slice(at, at + size).map((t) => ({ title: { value: t }, year: { value: '2008' } })) } }))
  }
  if (u.hostname === 'en.wikipedia.org') {
    if (fail === 'wiki') return Promise.resolve(json({}, 429))
    if (q.get('prop') === 'revisions') return Promise.resolve(json({ query: { pages: q.get('titles')!.split('|').map((t) => ({ title: t, revisions: [{ slots: { main: { content: pages[t] ?? '' } } }] })) } }))
    if (q.get('generator') === 'search') return Promise.resolve(json({ query: { pages: Object.keys(pages).map((title, i) => ({ title, description: 'a film', index: i })) } }))
    return Promise.resolve(json({ query: { pages: [{}] } }))
  }
  if (u.hostname === 'www.googleapis.com') {
    if (fail === 'quota') return Promise.resolve(json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403))
    if (u.pathname.endsWith('/search')) {
      const movie = q.get('q')!.replace(/ movie songs$/, '')
      videos = [{ id: `${movie}-a`.replace(/ /g, ''), title: `${movie} first Video Song | ${movie}` }]
      return Promise.resolve(json({ items: videos.map((v) => ({ id: { videoId: v.id } })) }))
    }
    return Promise.resolve(json({ items: videos.map((v) => ({ id: v.id, snippet: { title: v.title, channelTitle: 'Label', description: '' }, contentDetails: { duration: 'PT4M' }, status: { embeddable: true } })) }))
  }
  return Promise.resolve(json({}))
}
const run = () => curate({ delay: 0, pageSize: 10 })
const harris = async () => (await lib.listPlaylists()).find((p) => p.kind === 'composer' && p.entity === 'Harris Jayaraj')!

beforeEach(async () => {
  vi.restoreAllMocks(); vi.stubGlobal('fetch', vi.fn(net))
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); localStorage.clear()
  localStorage.setItem('gm-yt-key', JSON.stringify('test'))
  await useApp.getState().reload(); await usePA.getState().load()
  await useApp.getState().patchSettings({ agentAutoFetch: true })
  pages = Object.fromEntries(HARRIS.map((f) => [f, film('Tamil', 'Harris Jayaraj', [`${f} first`, `${f} second`])]))
  composed = { Harris_Jayaraj: HARRIS }; calls = []; fail = null; videos = []
})

describe('catalogue rules', () => {
  const re = /harris/i
  it('counts only this composer, once, and never themes', () => {
    const shared = film('Tamil', 'Harris Jayaraj, Anirudh', ['Mine', 'Theirs'], '| music1 = Harris Jayaraj\n| music2 = Anirudh\n')
    expect(songsByComposer(shared, { page: 'X' }, re).map((s) => s.title)).toEqual(['Mine'])
    expect(songsByComposer(film('Tamil', 'Harris Jayaraj, Anirudh', ['Unclear']), { page: 'X' }, re)).toEqual([])
    expect(songsByComposer(film('Tamil', 'Harris Jayaraj', ['Anbe', 'Anbe (Reprise)', 'Hero Theme', 'Anbe (Instrumental)']), { page: 'X' }, re).map((s) => s.title)).toEqual(['Anbe'])
    expect(songsByComposer(film('Tamil', 'Yuvan', ['Other']), { page: 'X' }, re)).toEqual([])
  })
  it('reads a film’s separate soundtrack article, taking the chosen language’s table', () => {
    const page = '{{Infobox film\n| music = Harris Jayaraj\n}}\n== Music ==\n{{Main|Minnale (soundtrack)}}'
    const text = '{{Infobox album\n| artist = Harris Jayaraj\n}}\n=== Telugu ===\n{{Track listing\n| title1 = Cheli\n}}\n=== Tamil ===\n{{track listing\n| title1 = Vaseegara\n}}'
    expect(soundtrackLink(page)).toBe('Minnale (soundtrack)')
    expect(soundtrackLink('{{Main|List of accolades received by Thuppakki}}')).toBeUndefined()
    const got = songsByComposer(page, { page: 'Minnale' }, re, { page: 'Minnale (soundtrack)', text }, 'tamil')
    expect(got.map((s) => s.title)).toEqual(['Vaseegara'])
    expect(got[0]).toMatchObject({ movie: 'Minnale', page: 'Minnale', url: 'https://en.wikipedia.org/wiki/Minnale_(soundtrack)' })
  })
  it('does not take another language’s upload', () => {
    const v = (title: string) => ({ id: 'x', title, channel: 'Label', description: '', tags: [], durationSec: 240, embeddable: true })
    expect(isThatSong(v('O Sukumari Video Song | Anniyan'), 'O Sukumari', 'Anniyan', 'tamil')).toBe(true)
    expect(isThatSong(v('O Sukumari Telugu Video Song | Anniyan'), 'O Sukumari', 'Anniyan', 'tamil')).toBe(false)
  })
  it('matches spelling variants, not merely similar titles', () => {
    expect(nameKey('Varanaam Aayiram')).toBe(nameKey('Vaaranam Aayiram'))
    expect(nameKey('Puli')).not.toBe(nameKey('Kutti Puli'))
  })
  it('prefers the Tamil film among films sharing a name', async () => {
    pages = { 'Puli (2010 film)': film('Telugu', 'A', ['x']), 'Puli (2015 film)': film('Tamil', 'B', ['y']) }
    expect((await findFilms('puli')).map((f) => f.page)).toEqual(['Puli (2015 film)'])
  })
})

describe('automatic curation', () => {
  it('does nothing online while Web Fetch is off, and starts once it is on', async () => {
    await useApp.getState().patchSettings({ agentAutoFetch: false })
    await run(); expect(calls).toEqual([]); expect(await lib.listPlaylists()).toEqual([])
    expect(useCurator.getState().message).toMatch(/Web Fetch is off/)
    await useApp.getState().patchSettings({ agentAutoFetch: true }); await run()
    expect(await lib.listPlaylists()).not.toEqual([])
  })
  it('reads every page with no 20-song cap, and a second run creates and fetches nothing again', async () => {
    await run()
    const p = await harris()
    expect(p).toMatchObject({ auto: true, name: 'Harris Jayaraj Collection', language: 'tamil' })
    expect(p.expected).toHaveLength(60); expect(p.expected![0].singers).toBe('Sid Sriram')
    const count = (await lib.listPlaylists()).length; calls = []
    await run()
    expect((await lib.listPlaylists()).length).toBe(count); expect(calls.filter((h) => h !== 'www.googleapis.com')).toEqual([])
  })
  it('keeps identified and playable apart, and gives a film a playlist only when something plays', async () => {
    await run()
    const p = await harris()
    expect(p.trackIds).toHaveLength(30); expect(p.expected!.filter((e) => e.trackId)).toHaveLength(30); expect(p.status).toBe('partial')
    const films = (await lib.listPlaylists()).filter((x) => x.kind === 'movie')
    expect(films).toHaveLength(30); expect(films[0].expected).toHaveLength(2); expect(films[0].trackIds).toHaveLength(1)
  })
  it('follows soundtrack articles during discovery', async () => {
    composed.Harris_Jayaraj = ['Minnale']
    pages = { Minnale: '{{Infobox film\n| music = Harris Jayaraj\n}}\n{{Main|Minnale (soundtrack)}}', 'Minnale (soundtrack)': '{{track listing\n| title1 = Vaseegara\n| title2 = Venmathi\n}}' }
    await run()
    expect((await harris()).expected!.map((e) => e.title)).toEqual(['Vaseegara', 'Venmathi'])
  })
  it('resumes where it stopped after a failure or restart', async () => {
    fail = 'wiki'; await run()
    expect(useCurator.getState().message).toMatch(/partly done.*slow down/)
    fail = null; await closeDb(); await run()
    expect((await harris()).expected).toHaveLength(60); expect((await loadState()).composers['Harris Jayaraj'].done).toBe(true)
  })
  it('stops at the daily search budget or an exhausted quota without losing the catalogue', async () => {
    composed.Harris_Jayaraj = Array.from({ length: 60 }, (_, i) => `Big ${String(i).padStart(2, '0')}`)
    pages = Object.fromEntries(composed.Harris_Jayaraj.map((f) => [f, film('Tamil', 'Harris Jayaraj', [`${f} first`])]))
    await run(); expect((await loadState()).used).toBe(DAILY_BACKGROUND_SEARCHES); expect((await harris()).trackIds).toHaveLength(DAILY_BACKGROUND_SEARCHES)
    await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); localStorage.removeItem('gm-yt-songs'); await useApp.getState().reload(); await useApp.getState().patchSettings({ agentAutoFetch: true })
    fail = 'quota'; await run()
    expect((await harris()).expected).toHaveLength(60); expect((await harris()).trackIds).toEqual([]); expect(useCurator.getState().message).toMatch(/quota/i)
  })
  it('never edits your own playlists and never restores a song you removed', async () => {
    const own = (await lib.createPlaylist('My Mix', ['x'])) as { value: { id: string } }
    await run()
    const p = await harris(); const gone = p.trackIds[0]
    await lib.removeFromPlaylist(p.id, gone); await curate({ delay: 0, pageSize: 10, only: 'Harris Jayaraj' })
    expect((await harris()).trackIds).not.toContain(gone); expect((await harris()).expected).toHaveLength(60)
    expect((await lib.getPlaylist(own.value.id))!.trackIds).toEqual(['x'])
  })
  it('Bobo plays the organised collection and answers about it', async () => {
    await run()
    const play = vi.spyOn(usePlayer.getState(), 'playTracks').mockResolvedValue(undefined)
    expect((await handleMessage('Play Harris songs')).text).toMatch(/Playing your Harris Jayaraj Collection \(30 songs\)/)
    expect(play).toHaveBeenCalled()
    expect((await handleMessage('How many are missing?')).text).toMatch(/30 of 60/)
    expect((await handleMessage('More old songs')).text).toMatch(/before 2010/)
    expect((await handleMessage('ஹாரிஸ் ஜெயராஜ் பாடல்கள் play')).text).toBeTruthy()
    expect((await handleMessage('Add Anirudh also')).text).toMatch(/Add Anirudh songs into/)
  })
  it('with Web Fetch off, Bobo asks before searching', async () => {
    await useApp.getState().patchSettings({ agentAutoFetch: false })
    const r = await handleMessage('Show Ghajini movie songs')
    expect(r.text).toMatch(/Web Fetch is off/); expect(r.chips).toEqual(['Yes', 'No']); expect(calls).toEqual([])
  })
})
