import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import type { Playlist } from '@/db/types'
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { dropContextCache } from '@/agent/context'
import { handleMessage, setPreprocessor } from '@/agent/dialogue'
import type { MusicVideo } from '@/streaming/search'
import * as lib from './library'
import { merge3 } from './merge'
import { moviePlaylists } from './curator'
import { matchLocal } from './collections'
import { score } from './match'
import * as m from './missing'
import { parseSoundtrack } from './soundtrack'

// The track list as Wikipedia gives it; the uploads below are test stand-ins, not real videos.
const SONGS = ['Hey', 'Osaka Osaka', 'Oh Penne', 'Chennai City Gangsta', 'Engadi Porandha', 'Ailasa Ailasa']
const FILM = 'Vanakkam Chennai'
const video = (title: string, extra: Partial<MusicVideo> = {}): MusicVideo => ({ id: title.replace(/\W/g, ''), title, channel: 'Sony Music South', description: 'Music: Anirudh Ravichander', tags: [], durationSec: 250, embeddable: true, ...extra })

let uploads: MusicVideo[] = []
let broken: 'quota' | 'network' | null = null
let queries: string[] = []
let gate: Promise<void> | null = null
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

async function net(input: RequestInfo | URL) {
  const u = new URL(String(input))
  if (u.hostname !== 'www.googleapis.com') return json({ query: { pages: [{}] } })
  await gate
  if (broken === 'network') throw new TypeError('offline')
  if (broken === 'quota') return json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403)
  if (u.pathname.endsWith('/search')) {
    queries.push(u.searchParams.get('q')!)
    return json({ items: uploads.map((v) => ({ id: { videoId: v.id } })) })
  }
  const ids = u.searchParams.get('id')!.split(',')
  return json({ items: uploads.filter((v) => ids.includes(v.id)).map((v) => ({ id: v.id, snippet: { title: v.title, channelTitle: v.channel, description: v.description, tags: v.tags }, contentDetails: { duration: 'PT4M10S' }, status: { embeddable: v.embeddable } })) })
}

const upload = (song: string) => video(`${song} Video Song | ${FILM}`)
const list = async (id = 'vc') => (await lib.getPlaylist(id))!
const status = async (title: string) => (await list()).expected!.find((e) => e.title === title)!.status
const track = (id: string, title: string) => lib.putTrack({ id, kind: 'youtube', title, album: FILM, ytVideoId: id, url: `https://youtu.be/${id}`, addedAt: 1, favourite: true, playCount: 3 })
const make = async (extra: Partial<Playlist> = {}, have = ['Oh Penne']) => {
  for (const t of have) await track(`own-${t}`, t)
  await lib.putPlaylist({ id: 'vc', name: `${FILM} – Original Soundtrack`, kind: 'movie', entity: FILM, wiki: FILM, composer: 'Anirudh Ravichander', trackIds: have.map((t) => `own-${t}`), favourite: false, createdAt: 1, updatedAt: 1, expected: SONGS.map((title) => ({ title, ...(have.includes(title) ? { trackId: `own-${title}` } : {}) })), ...extra })
}

beforeEach(async () => {
  vi.restoreAllMocks(); vi.stubGlobal('fetch', vi.fn(net))
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); setPreprocessor(null); window.location.hash = '#/'; localStorage.clear()
  localStorage.setItem('gm-yt-key', JSON.stringify('test'))
  await useApp.getState().reload(); await usePA.getState().load()
  await useApp.getState().patchSettings({ agentAutoFetch: true })
  m.useMissing.setState({ jobs: {} })
  uploads = SONGS.map(upload); broken = null; queries = []; gate = null
})

describe('matching', () => {
  const want = (title: string) => ({ title, film: FILM, composer: 'Anirudh Ravichander', singers: 'Papon, Maria Roe Vincent' })
  const verdict = (v: string, title: string, extra?: Partial<MusicVideo>) => score(video(v, extra), want(title)).verdict
  it('accepts the usual ways an upload is titled', () => {
    expect(verdict('Hey Video Song | Vanakkam Chennai | Anirudh', 'Hey')).toBe('ok')
    expect(verdict('Vanakkam Chennai - Oh Penne Official Full Video | Shiva, Priya Anand', 'Oh Penne')).toBe('ok')
    expect(verdict('Hey (From "Vanakkam Chennai")', 'Hey')).toBe('ok')
    expect(verdict('Yengadi Porantha Song - Vanakkam Chennai', 'Engadi Porandha')).toBe('ok')
    expect(verdict('Chennai City Gangsta Lyric Video Vanakkam Chennai', 'Chennai City Gangsta')).toBe('ok')
  })
  it('rejects look-alikes, versions, other languages and non-songs', () => {
    expect(verdict('They Call Me - Vanakkam Chennai', 'Hey')).toBe('no')
    expect(verdict('Hey Penne Video Song | Vanakkam Chennai', 'Hey')).toBe('no')
    expect(verdict('Vanakkam Chennai Dialogue - Hey', 'Hey')).toBe('no')
    for (const t of ['Oh Penne Remix', 'Oh Penne Cover', 'Oh Penne BGM', 'Oh Penne Telugu', 'Oh Penne (International)', 'Oh Penne Karaoke']) expect(verdict(`${t} | Vanakkam Chennai`, 'Oh Penne'), t).toBe('no')
    expect(verdict('Hey Song', 'Hey', { description: '', channel: 'Someone' })).toBe('weak')
    expect(verdict('Hey Video Song | Vanakkam Chennai', 'Hey', { embeddable: false })).toBe('embed')
  })
  it('does not match a saved song just because a short name is inside its title', () => {
    expect(matchLocal([{ id: 'x', kind: 'youtube', title: 'They Said', album: FILM, addedAt: 1, favourite: false, playCount: 0 }], { title: 'Hey' }, FILM)).toBeUndefined()
  })
  it('tells apart two entries with one name', () => {
    const r = parseSoundtrack('{{Track listing\n| title1 = Oh Penne\n| title2 = Oh Penne\n| note2 = International\n}}')
    expect(r.songs.map((s) => s.title)).toEqual(['Oh Penne', 'Oh Penne (International)'])
  })
})

describe('fetch missing songs', () => {
  it('offers nothing when nothing is missing, and counts what is', async () => {
    await make({}, SONGS); expect(m.fetchable(await list())).toHaveLength(0)
    await make({}, SONGS.slice(1)); expect(m.fetchable(await list())).toHaveLength(1)
    await make(); expect(m.fetchable(await list())).toHaveLength(5)
    expect(m.counts(await list())).toEqual({ identified: 6, playable: 1, unavailable: 5 })
  })

  it('searches, adds verified sources in soundtrack order and leaves the rest alone', async () => {
    await make({ auto: true })
    const before = await lib.getTrack('own-Oh Penne')
    const r = (await m.fetchMissing('vc'))!
    expect(r.message).toBe('5 of 5 missing tracks found and added.')
    const p = await list()
    expect((await Promise.all(p.trackIds.map((id) => lib.getTrack(id)))).map((t) => t!.title)).toEqual(SONGS)
    expect(await lib.getTrack('own-Oh Penne')).toEqual(before)
    expect(m.counts(p)).toEqual({ identified: 6, playable: 6, unavailable: 0 })
    expect(await lib.listPlaylists()).toHaveLength(1)
    expect(queries).toEqual([`${FILM} movie songs`])                 // one search answered all five
  })

  it('keeps your own order and adds without repeating', async () => {
    await make({ trackIds: ['own-Ailasa Ailasa', 'own-Hey'] }, ['Hey', 'Ailasa Ailasa'])
    await m.fetchMissing('vc'); await m.fetchMissing('vc')
    const p = await list()
    expect(p.trackIds.indexOf('own-Ailasa Ailasa')).toBeLessThan(p.trackIds.indexOf('own-Hey'))
    expect(new Set(p.trackIds).size).toBe(6); expect(p.trackIds).toHaveLength(6)
  })

  it('records why a song could not be added', async () => {
    uploads = [upload('Hey'), { ...upload('Osaka Osaka'), embeddable: false }, video('Engadi Porandha Song', { description: '', channel: 'Fan' })]
    await make()
    const r = (await m.fetchMissing('vc'))!
    expect(r.added).toEqual(['Hey'])
    expect(r.message).toBe('1 of 5 missing tracks found and added. 4 could not be verified.')
    expect(await status('Hey')).toBe('AVAILABLE')
    expect(await status('Osaka Osaka')).toBe('EMBEDDING_UNAVAILABLE')
    expect(await status('Engadi Porandha')).toBe('METADATA_UNVERIFIED')
    expect(await status('Ailasa Ailasa')).toBe('SOURCE_NOT_FOUND')
    expect(queries).toContain(`Ailasa Ailasa ${FILM} song`)          // looked for by name too
  })

  it('reports quota and network failures, and a retry really searches again', async () => {
    await make()
    broken = 'quota'
    expect((await m.fetchMissing('vc'))!.message).toMatch(/^0 of 5 .*quota/)
    expect(await status('Hey')).toBe('API_ERROR')
    broken = 'network'
    expect((await m.fetchMissing('vc'))!.reason).toMatch(/couldn’t reach Google/)
    expect(await status('Hey')).toBe('TEMPORARILY_UNAVAILABLE')
    expect((await list()).trackIds).toEqual(['own-Oh Penne'])
    broken = null; uploads = []
    await m.fetchMissing('vc'); const first = queries.length
    uploads = SONGS.map(upload)
    expect((await m.fetchMissing('vc'))!.added).toHaveLength(5)      // not answered from the earlier empty result
    expect(queries.length).toBeGreaterThan(first)
  })

  it('runs one job at a time per playlist', async () => {
    await make()
    let open!: () => void; gate = new Promise((r) => { open = r })
    const a = m.fetchMissing('vc'); const b = m.fetchMissing('vc')
    expect(b).toBe(a)
    await vi.waitFor(() => expect(m.useMissing.getState().jobs.vc?.running).toBe(true))
    open(); await a
    expect(queries).toHaveLength(1)
    expect(m.useMissing.getState().jobs.vc).toMatchObject({ running: false, added: 5 })
  })

  it('does not search online while Web Fetch is off, but uses what is saved', async () => {
    await make(); await track('mine', 'Hey')
    await useApp.getState().patchSettings({ agentAutoFetch: false })
    const r = (await m.fetchMissing('vc'))!
    expect(r.added).toEqual(['Hey']); expect(r.message).toMatch(/Web Fetch is off/)
    expect(queries).toHaveLength(0)
  })

  it('leaves out a song you removed', async () => {
    await make(); await lib.removeFromPlaylist('vc', 'own-Oh Penne')
    expect(m.fetchable(await list())).toHaveLength(5)
    await m.fetchMissing('vc')
    expect((await list()).trackIds).not.toContain('own-Oh Penne')
  })

  it('keeps what was found when the automatic collections are rebuilt', async () => {
    const entries = SONGS.map((title) => ({ title, movie: FILM, page: FILM }))
    await lib.putPlaylist({ id: 'composer-anirudh', name: 'Anirudh', kind: 'composer', entity: 'Anirudh', auto: true, trackIds: [], favourite: false, createdAt: 1, updatedAt: 1, expected: entries })
    await make({ auto: true, expected: entries, trackIds: [] }, [])
    await m.fetchMissing('vc'); await moviePlaylists()
    expect(m.counts(await list())).toMatchObject({ playable: 6 })
    expect(m.counts(await list('composer-anirudh'))).toMatchObject({ playable: 6 })
  })

  it('is the same operation when asked through Bobo', async () => {
    await make()
    expect((await handleMessage('How many are missing from Vanakkam Chennai?')).text).toMatch(/^5 of 6/)
    expect((await handleMessage('Fetch the missing songs in Vanakkam Chennai')).text).toMatch(/Added “Hey”.*6 available to play/)
    expect((await handleMessage('How many are still missing?')).text).toMatch(/^0 of 6/)
    for (const t of await lib.listTracks()) await lib.deleteTrack(t.id)
    await make(); uploads = []
    await handleMessage('Fetch the missing songs in Vanakkam Chennai')
    uploads = SONGS.map(upload)
    expect((await handleMessage('Try finding the remaining songs again')).text).toMatch(/Added/)
    expect(m.useMissing.getState().jobs.vc.added).toBe(5)            // the menu's job record, so one service did both
  })

  it('carries statuses to other devices: a found source wins, else the newer attempt', () => {
    const rec = (e: object) => ({ id: 'vc', updatedAt: 1, expected: [{ title: 'Hey', ...e }] })
    const merged = (a: object, b: object) => (merge3(rec({}), rec(a), rec(b)).expected as object[])[0]
    expect(merged({ trackId: 't', status: 'AVAILABLE', checkedAt: 1 }, { status: 'SOURCE_NOT_FOUND', reason: 'none', checkedAt: 2 })).toEqual({ title: 'Hey', trackId: 't', status: 'AVAILABLE', checkedAt: 1 })
    expect(merged({ status: 'API_ERROR', reason: 'quota', checkedAt: 5 }, { status: 'SOURCE_NOT_FOUND', checkedAt: 2 })).toMatchObject({ status: 'API_ERROR', reason: 'quota' })
  })
})
