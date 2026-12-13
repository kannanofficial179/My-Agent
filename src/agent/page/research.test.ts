import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb, getDb, wipeAll } from '@/db/db'
import { useLife } from '@/life/store'
import { usePlans } from '@/guidance/store'
import { clearResearchCache } from '@/research/engine'
import { useResearchPrefs } from '@/research/prefs'
import { setSearchKey } from '@/streaming/search'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { dropContextCache } from '../context'
import { resetResearchMemory } from '../actions/research'
import { handleMessage, setPreprocessor } from '../dialogue'
import { setNavigator } from '../nav'
import { clearPage } from './context'

const ask = (t: string) => handleMessage(t)
const T = 'Sleeping seven to nine hours each night is recommended for most adults by sleep researchers around the world.'
function net(over: { search?: number } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const u = String(input); const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
    if (u.startsWith('/api/search')) return over.search ? j({ configured: false }, over.search) : j({ configured: true, results: [{ title: 'Sleep guide for adults', url: 'https://one.com/a', snippet: 'Adults sleep hours.' }, { title: 'Hours of sleep', url: 'https://two.com/a', snippet: 'Adults need sleep.' }] })
    if (u.startsWith('/api/page')) return j({ state: 'ok', text: T, published: '2026-04-01' })
    if (u.includes('googleapis.com/youtube/v3/search')) return j({ items: [{ id: { videoId: 'vid1' }, snippet: { title: 'Build discipline for beginners', channelTitle: 'Chan', description: 'discipline basics', publishedAt: '2026-01-01T00:00:00Z' } }, { id: { videoId: 'vid2' }, snippet: { title: 'No embed discipline', channelTitle: 'Chan' } }] })
    if (u.includes('googleapis.com/youtube/v3/videos')) return j({ items: [{ id: 'vid1', contentDetails: { duration: 'PT10M' }, status: { embeddable: true } }, { id: 'vid2', contentDetails: { duration: 'PT5M' }, status: { embeddable: false } }] })
    return j({}, 404)
  }))
}
beforeEach(async () => {
  vi.unstubAllGlobals(); localStorage.clear(); await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); dropContextCache(); clearPage(); sessionStorage.clear(); setPreprocessor(null); window.location.hash = '#/'
  clearResearchCache(); resetResearchMemory(); useResearchPrefs.setState({ prefs: { enabled: false, language: 'en', safe: 'moderate', depth: 'quick', recent: false, preferred: [] } })
  useLife.setState({ loaded: false, rules: [], ruleEntries: [], routines: [], completions: [] }); usePlans.setState({ loaded: false, plans: [] })
  await useApp.getState().reload(); await usePA.getState().load(); setNavigator((to) => { window.location.hash = `#${to}` }); await getDb(); await wipeAll()
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

describe('Bobo research', () => {
  it('does not pretend to have searched when web research is off', async () => {
    net(); const r = await ask('search the web for how much sleep adults need'); expect(r.text).toMatch(/allow web search|switched off/i)
    expect((fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => String(c[0]).startsWith('/api'))).toHaveLength(0)
  })
  it('answers with numbered sources, says it is from live pages, and saves the search to history', async () => {
    useResearchPrefs.getState().set({ enabled: true }); net()
    const r = await ask('research how much sleep adults need'); expect(r.ok).toBe(true); expect(r.text).toMatch(/seven to nine hours.*\[1\]\[2\]/s); expect(r.text).toMatch(/live web pages, not from my own knowledge/)
    expect(await (await getDb()).getAll('researchHistory')).toHaveLength(1)
    expect((await ask('show the sources')).text).toMatch(/\[1\] Sleep guide for adults — https:\/\/one\.com\/a \(2026-04-01\)/)
    expect((await ask('compare sources')).text).toMatch(/2 sources from 2 sites/)
  })
  it('says plainly when no search provider is set up on the site', async () => {
    useResearchPrefs.getState().set({ enabled: true }); net({ search: 501 })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => { const u = String(input); const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s }); if (u.startsWith('/api/search')) return j({ configured: false }, 501); if (u.includes('opensearch')) return j(['q', ['Sleep']]); return j({ extract: T, content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Sleep' } } }) }))
    const r = await ask('search for sleep hours adults'); expect(r.text).toMatch(/Wikipedia from only|from Wikipedia only|only Wikipedia was searched/)
  })
  it('does not take over searches meant for notes or music', async () => {
    useResearchPrefs.getState().set({ enabled: true }); net(); await ask('search notes for sleep'); await ask('search songs by Rahman')
    expect((fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => String(c[0]).startsWith('/api/search'))).toHaveLength(0)
  })
})

describe('Bobo learning videos', () => {
  it('explains why each video was picked, leaves out ones that cannot be played in the app, and saves one to a collection', async () => {
    net(); setSearchKey('KEYKEYKEY')
    const r = await ask('find videos to improve my discipline'); expect(r.ok).toBe(true)
    expect(r.text).toMatch(/1\. Build discipline for beginners/); expect(r.text).toMatch(/Picked because its title mentions “disciplin/); expect(r.text).not.toMatch(/No embed discipline/); expect(r.text).toMatch(/1 more can only be watched on the site itself/)
    const s = await ask('save the first one'); expect(s.ok).toBe(true)
    const db = await getDb(); const cols = await db.getAll('learningCollections'); expect(cols).toHaveLength(1); expect(cols[0].videoIds).toHaveLength(1); expect(await db.getAll('videos')).toHaveLength(1)
    expect((await ask('save the first one')).text).toMatch(/already in/)
    expect(await db.getAll('learningCollections').then((c) => c[0].videoIds)).toHaveLength(1)
  })
  it('needs the person’s own key, and says so without searching', async () => {
    net(); const r = await ask('find videos to improve my confidence'); expect(r.ok).toBe(false); expect(r.text).toMatch(/needs your video search key/)
  })
  it('will not play a video the app is not allowed to play, or when streaming is off', async () => {
    net(); setSearchKey('KEYKEYKEY'); await ask('find videos to improve my discipline')
    expect((await ask('play the first one')).text).toMatch(/Streaming switched on/)
  })
})

describe('Bobo life guidance', () => {
  it('asks one question at a time, drafts without saving anything, and only creates routines after two yeses', async () => {
    const a = await ask('I want to start a new life'); expect(a.chips).toContain('Health'); expect(a.text).toMatch(/What do you want to change first/)
    const b = await ask('discipline'); expect(b.text).toMatch(/how much time/)
    const c = await ask('20 minutes'); expect(c.text).toMatch(/draft plan\. Nothing has been created yet/); expect(c.text).toMatch(/Week 1:/)
    expect(useLife.getState().routines).toHaveLength(0); expect(useLife.getState().rules).toHaveLength(0)
    const d = await ask('yes'); expect(d.text).toMatch(/Saved your discipline plan/); expect(useLife.getState().routines).toHaveLength(0)
    const e = await ask('yes'); expect(e.text).toMatch(/1 routine and 1 rule created/)
    expect(useLife.getState().routines).toHaveLength(1); expect(useLife.getState().rules).toHaveLength(1); expect((await (await getDb()).getAll('lifePlans'))[0].status).toBe('applied')
  })
  it('a plan stays small: week one is one routine, and the daily time is respected', async () => {
    await ask('help me become more disciplined'); const r = await ask('15 minutes'); expect(r.ok).toBe(true)
    const plan = usePlans.getState().plans[0]; expect(plan.routines[0].week).toBe(1); expect(plan.routines.filter((x) => x.repeat !== 'custom').reduce((s, x) => s + x.minutes, 0)).toBeLessThanOrEqual(15)
  })
  it('declining drops the draft and creates nothing', async () => {
    await ask('guide me'); await ask('health'); await ask('30 minutes'); const r = await ask('no'); expect(r.text).toMatch(/dropped that draft/)
    expect(usePlans.getState().plans).toHaveLength(0); expect(useLife.getState().routines).toHaveLength(0)
  })
  it('leaving the question to ask something else is not trapped', async () => {
    await ask('guide me'); const r = await ask('show my tasks'); expect(r.text).not.toMatch(/couldn’t tell which area/)
  })
  it('reviews only recorded data', async () => {
    expect((await ask('how am I doing')).text).toMatch(/nothing recorded for this period yet/)
    await useLife.getState().load(); const rt = await useLife.getState().addRoutine({ name: 'Walk', start: '00:01' }); await useLife.getState().markRoutine(rt.id, new Date().toLocaleDateString('en-CA'), 'done')
    expect((await ask('I completed my first week')).text).toMatch(/completed 1 of 1 planned routines \(100%\)/)
  })
})
