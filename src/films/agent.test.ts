/** The whole path: the message, a real browser, real local film sites, the real download manager. Only the film database's answers are written here. */
import { Blob as RealBlob } from 'node:buffer'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetBrowserMemory } from '@/browser/bobo/flow'
import { connect, liveIO, probeFile, turnOff, useLive } from '@/browser/live/client'
import { resetTasks, useTasks } from '@/browser/live/tasks'
import { useSafety } from '@/browser/safety'
import * as b from '@/browser/store'
import { answerConfirm } from '@/control/engine'
import { useControl } from '@/control/store'
import { getDb } from '@/db/db'
import { copyOf, useOffline } from '@/streaming/downloads'
import * as lib from '@/streaming/library'
import { useApp } from '@/store/app'
import { setLast } from './agent'
import { filmFlow } from './flow'
import { filmIO } from './identify'

vi.mock('@/browser/url', async (o) => ({ ...await o<typeof import('@/browser/url')>(), searchUrl: (q: string) => `http://find.test/?q=${encodeURIComponent(q)}` }))
const load = (p: string) => import(/* @vite-ignore */ ['../..', p].join('/')), ORIGIN = 'http://localhost:5173'
let site: { log: string[]; state: { cutAt: number; wall: boolean; slow: number }; clip: Buffer; hosts: Record<string, string>; close(): Promise<void> }, c: { port: number; issue(o: string): string; close(): Promise<void> }, dir: string
beforeAll(async () => {
  vi.stubGlobal('Blob', RealBlob); dir = mkdtempSync(join(tmpdir(), 'hobbay-films-')); site = await (await load('e2e/fixtures/films/site.mjs')).startFilmSites(); c = await (await load('companion/server.mjs')).startCompanion({ port: 0, dir, hosts: site.hosts })
  liveIO.fetch = ((url: string, init?: RequestInit) => new Promise((res, rej) => {
    const u = new URL(url), r = request({ host: u.hostname, port: u.port, path: u.pathname, method: init?.method ?? 'GET', headers: { ...(init?.headers as Record<string, string>), origin: ORIGIN } }, (m) => res(new Response(Readable.toWeb(m) as unknown as ReadableStream, { status: m.statusCode, headers: Object.entries(m.headers).map(([k, v]) => [k, String(v)] as [string, string]) })))
    r.on('error', rej); init?.signal?.addEventListener('abort', () => { r.destroy(); rej(new DOMException('x', 'AbortError')) }); r.end(init?.body as string | undefined)
  })) as typeof liveIO.fetch
}, 30_000)
afterAll(async () => { turnOff(false); await c?.close(); await site?.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); vi.unstubAllGlobals() }, 30_000)

// ---------- the film database
const q = (id: string) => ({ mainsnak: { datavalue: { value: { id } } } }), s = (v: string) => ({ mainsnak: { datavalue: { value: v } } }), y = (n: number) => ({ mainsnak: { datavalue: { value: { time: `+${n}-01-01T00:00:00Z` } } } })
const item = (id: string, name: string, description: string, claims: object = {}) => ({ id, labels: { en: { value: name } }, descriptions: { en: { value: description } }, claims })
const DB: Record<string, ReturnType<typeof item>> = {
  Q1: item('Q1', 'Kite Days', '2012 short film', { P577: [y(2012)], P364: [q('Q1860')], P57: [q('Q50')], P6216: [{ ...q('Q19652'), qualifiers: {} }] }), Q2: item('Q2', 'City of Gold', '2019 Tamil film', { P577: [y(2019)], P364: [q('Q5885')], P57: [q('Q50')], P6216: [q('Q50423863')] }),
  Q3: item('Q3', 'River', '1951 film', { P577: [y(1951)], P57: [q('Q50')] }), Q4: item('Q4', 'River', '2009 Tamil film', { P577: [y(2009)], P364: [q('Q5885')], P57: [q('Q50')] }), Q5: item('Q5', 'Kite Days', 'soundtrack album'),
  Q60: item('Q60', 'Puli', 'dog breed'), Q61: item('Q61', 'Puli', 'village in Indonesia'), Q62: item('Q62', 'Puli', '2015 Tamil film', { P577: [y(2015)], P364: [q('Q5885')], P57: [q('Q50')] }), Q63: item('Q63', 'Puli', '1985 film', { P577: [y(1985)], P57: [q('Q51')] }), Q64: item('Q64', 'Puli Bidda', '1981 film', { P577: [y(1981)], P57: [q('Q50')] }),
  Q50: item('Q50', 'Asha Raman', 'director'), Q1860: item('Q1860', 'English', 'language'), Q5885: item('Q5885', 'Tamil', 'language'),
}
let dbDown = false
filmIO.fetch = async (url) => { const p = new URL(url, 'http://x').searchParams; if (p.get('action') === 'query') { if (dbDown) return new Response('', { status: 429 }); const t = /inlabel:"([^"]+)"/.exec(p.get('srsearch')!)![1].toLowerCase(), lang = /P364=(Q\d+)/.exec(p.get('srsearch')!)?.[1]; return Response.json({ query: { search: Object.values(DB).filter((e) => { const c = e.claims as { P57?: unknown; P364?: ReturnType<typeof q>[] }; return c.P57 && e.labels.en.value.toLowerCase().includes(t) && (!lang || c.P364?.some((x) => x.mainsnak.datavalue.value.id === lang)) }).map((e) => ({ title: e.id })) } }) }
  if (p.get('action') === 'wbsearchentities' && p.get('search')!.toLowerCase() === 'puli') return Response.json({ search: [{ id: 'Q60' }, { id: 'Q61' }] })
  return Response.json(p.get('action') === 'wbsearchentities' ? { search: Object.values(DB).filter((e) => e.labels.en.value.toLowerCase() === p.get('search')!.toLowerCase()).map((e) => ({ id: e.id })) } : { entities: Object.fromEntries(p.get('ids')!.split('|').map((i) => [i, DB[i] ?? { id: i }])) }) }

beforeEach(async () => {
  site.log.length = 0; Object.assign(site.state, { cutAt: 0, wall: false, slow: 0 }); const db = await getDb(); await Promise.all((['browser', 'settings'] as const).map((x) => db.clear(x))); await lib.clearStreamingData(); useOffline.setState({ list: [], live: {} }); resetBrowserMemory(); resetTasks(); setLast(null)
  useApp.setState({ settings: { ...useApp.getState().settings, streamingEnabled: true, streamDest: undefined } as never }); useSafety.setState({ bobo: 'ready', analysisPaused: false, loaded: true, readable: [], todo: [], last: null }); location.hash = '#/browser'; localStorage.setItem('gm-live-browser', JSON.stringify({ port: c.port, token: c.issue(ORIGIN) }))
  b.useBrowser.setState({ loaded: false }); await b.loadBrowser(); b.useBrowser.setState({ prefs: { ...b.useBrowser.getState().prefs, analysis: 'allow' } }); if (useLive.getState().state === 'on') turnOff(false); expect(await connect()).toBe(true)
}, 30_000)
const asked: string[] = []
const say = async (t: string, yes = true) => { asked.length = 0; const off = useControl.subscribe((x) => { if (x.confirm && !asked.includes(x.confirm.text)) { asked.push(x.confirm.text); queueMicrotask(() => answerConfirm(yes)) } }); try { return (await filmFlow(t))! } finally { off() } }
const T = () => useTasks.getState().task!, done = async (id: string) => vi.waitFor(() => expect(copyOf(id)?.status).toBe('completed'), { timeout: 20_000 })

describe('finding a film and keeping it', () => {
  it('identifies, searches, checks the permission, asks, downloads the real file and puts it in the library once', async () => {
    const r = await say('Download Kite Days movie'); expect(r.text).toMatch(/Kite Days/); expect(asked).toHaveLength(1); expect(asked[0]).toMatch(/Download this film to this device\?[\s\S]*2012, English, by Asha Raman[\s\S]*720p, WEBM, 9\d\d(?:\.\d)? KB[\s\S]*public domain/)
    const [v] = await lib.listVideos(); await done(v.id); expect(v).toMatchObject({ title: 'Kite Days', year: 2012, language: 'English', category: 'movie', sourceUrl: 'http://library.test/get/kite_days_720p.webm', origin: { page: 'http://library.test/film/kite', licence: 'public domain', film: 'Q1' } }); expect(v.file!.name).not.toMatch(/[\\/]|\.\./)
    const { blobOf } = await import('@/streaming/offline'), kept = Buffer.from(await (await blobOf(copyOf(v.id)!)).arrayBuffer()); expect(kept.equals(site.clip)).toBe(true)
    expect(site.log.join('\n')).not.toMatch(/tamilrockers/); expect(site.log.filter((l) => l.includes('files.test')).join('\n')).not.toContain('COOKIE'); expect(T().steps.filter((x) => x.ok).map((x) => x.label).join('\n')).toMatch(/Identified[\s\S]*Searched the web[\s\S]*Permission found on library\.test[\s\S]*Checked the file/)
    const again = await say('Download Kite Days movie'); expect(again.text).toMatch(/already on this device/); expect(await lib.listVideos()).toHaveLength(1); expect(asked).toEqual([])
  }, 60_000)
  it('carries on after the connection broke in the middle', async () => {
    site.state.cutAt = 300_000; await say('download Kite Days movie to this device'); const [v] = await lib.listVideos(); await done(v.id); expect(asked).toEqual([]); expect(site.log.some((l) => /files\.test\S* bytes=[1-9]\d*-$/.test(l))).toBe(true); expect(copyOf(v.id)!.got).toBe(site.clip.length)
  }, 60_000)
  it('stores nothing after a no', async () => { const r = await say('Download Kite Days movie', false); expect(r.text).toContain('did not download'); expect(await lib.listVideos()).toEqual([]) }, 60_000)
  it('says no to a protected film whatever an uploader claims, and names where it can be watched', async () => {
    const r = await say('Download City of Gold Tamil movie.'); expect(r.text).toMatch(/found no permitted download, so nothing was downloaded\. It is recorded as a copyrighted film\.[\s\S]*recorded as copyrighted, so I don’t rely on that[\s\S]*JioHotstar/); expect(await lib.listVideos()).toEqual([]); expect(site.log.join()).not.toContain('gold.webm'); expect(asked).toEqual([])
  }, 60_000)
  it('says so when the film is unknown', async () => { const r = await say('Download Zzyzx Nights movie'); expect(r.text).toMatch(/no permitted download[\s\S]*couldn’t find a record/); expect(await lib.listVideos()).toEqual([]) }, 60_000)
  it('finds a film whose name belongs to villages and dogs too, the newest first', async () => {
    const r = await say('download puli movie'); expect(r.text).toMatch(/more than one film called “puli”:\n1\. “Puli” \(2015, Tamil, by Asha Raman\)\n2\. “Puli” \(1985[^\n]*\)\nWhich/); const n = await say('2015'); expect(n.text).toMatch(/“Puli” \(2015[\s\S]*Nothing records it as free/)
    setLast(null); expect((await say('download puli tamil movie')).text).toMatch(/I looked for “Puli” \(2015/); expect(site.log.filter((l) => /find\.test/.test(l)).join()).not.toMatch(/%22|\+OR\+|%20OR%20/)
  }, 60_000)
  it('does not call a film unknown when the database did not answer', async () => { dbDown = true; try { const r = await say('Download Puli movie'); expect(r.text).toContain('did not answer just now'); expect(r.text).not.toContain('couldn’t find a record') } finally { dbDown = false } }, 60_000)
  it('asks once which film, and takes the answer', async () => {
    const r = await say('Download River movie'); expect(r.text).toMatch(/more than one film called “River”[\s\S]*2009[\s\S]*1951[\s\S]*Which one/); expect(site.log).toEqual([]); const n = await say('the second one'); expect(n.text).toMatch(/“River” \((?:1951|2009)/); expect(n.text).toContain('no permitted download')
  }, 60_000)
  it('looks for another source, and a program that calls itself a film is refused', async () => {
    await say('download Kite Days movie to this device'); await done((await lib.listVideos())[0].id); site.log.length = 0; await say('Find another authorized source.'); expect(site.log.some((l) => l.startsWith('GET library.test'))).toBe(false); expect(T().steps.some((x) => !x.ok && /not a video/.test(x.note ?? ''))).toBe(true)
    const l = await lib.listVideos(); expect(l).toHaveLength(1); await done(l[0].id); expect(l[0].sourceUrl).toBe('http://second.test/kite_days_480p.webm')
  }, 90_000)
  it('leaves a human check to the person', async () => { site.state.wall = true; useApp.setState({ settings: { ...useApp.getState().settings, streamDest: 'device' } as never }); const own = DB.Q1.claims; DB.Q1.claims = { ...own, P856: [s('http://library.test/film/kite')] }; setLast({ ask: { title: 'Kite Days', id: 'Q1' }, seen: [], at: Date.now() })
    try { const r = await say('Find the official download option.'); expect(r.text).toMatch(/library\.test asks to check that you are a person/); expect(T().state).toBe('WAITING_FOR_USER'); expect(site.log.some((l) => l.includes('files.test'))).toBe(false); expect(await lib.listVideos()).toEqual([]) } finally { DB.Q1.claims = own } }, 60_000)
  it('says so when the live browser on this computer is an older version', async () => {
    const real = liveIO.fetch; liveIO.fetch = ((u: string, i?: RequestInit) => (/"cmd":"files"/.test(String(i?.body)) ? Promise.resolve(Response.json({ fault: { code: 'unknown', message: 'That is not something this browser does.' } })) : real(u, i))) as typeof liveIO.fetch
    try { const r = await say('Download Kite Days movie'); expect(r.ok).toBe(false); expect(r.text).toMatch(/older version[\s\S]*start it again/); expect(await lib.listVideos()).toEqual([]) } finally { liveIO.fetch = real }
  }, 60_000)
  it('the helper passes on only videos, only from public addresses', async () => {
    const sig = new AbortController().signal; expect((await probeFile('http://files.test/get/kite_days.exe', sig)).kind).toBe(''); expect(await probeFile('http://library.test/get/kite_days_720p.webm', sig)).toMatchObject({ kind: 'webm', size: site.clip.length, resumes: true, url: 'http://files.test/get/kite_days_720p.webm', name: 'kite days.webm' })
    for (const u of ['http://inside.test/a', 'http://127.0.0.1:1/x', 'file:///c:/x.mp4', 'http://192.168.1.1/x.mp4']) await expect(probeFile(u, sig)).rejects.toThrow()
  }, 30_000)
})
