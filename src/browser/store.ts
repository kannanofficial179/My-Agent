/** The browser's state: tabs, where each has been, bookmarks, history, reading list and preferences. Nothing here runs unless the browser is used. */
import { create } from 'zustand'
import { getDb, getSettingsRaw, saveSettingsRaw } from '@/db/db'
import { useAuth } from '@/lib/auth'
import { provider } from './provider'
import { BrowserError, type BrowserRow, type Entry, type Hit, type PageContent, type PageForm, type Prefs, type Saved, type SavedTabs, type Tab, type View } from './types'
import { clearSites } from './site'
import { SEARCH, autoFit, cleanUrl, embeds, hostOf, parseInput, safeAddress, searchUrl } from './url'

export const DEFAULTS: Prefs = { search: 'bing', homepage: '', startup: 'restore', history: true, precheck: true, temporary: false, downloads: false, popups: true, saver: 'balanced', analysis: 'ask', learn: false }
const HOME: Entry = { kind: 'home', url: '', title: 'New tab' }, HISTORY = 500, TABS = 20
interface State { loaded: boolean; prefs: Prefs; tabs: Tab[]; active: string; bookmarks: Saved[]; history: Saved[]; reading: Saved[]; /** Tabs whose page is really in memory, most recent first. */ alive: string[]; note: string | null; /** Answers prepared for a form on the page. Never stored. */ form: { url: string; form: PageForm; values: Record<string, string> } | null }
export const useBrowser = create<State>(() => ({ loaded: false, prefs: DEFAULTS, tabs: [], active: '', bookmarks: [], history: [], reading: [], alive: [], note: null, form: null }))
const set = useBrowser.setState, get = useBrowser.getState
const uid = (): string => crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)
const owner = () => useAuth.getState().user?.uid
const scope = () => owner() ?? 'local'
export const entryOf = (t?: Tab): Entry => t?.entries[t.at] ?? HOME
export const activeTab = () => get().tabs.find((t) => t.id === get().active)
const blank = (entries: Entry[] = [HOME], at = 0, view: View = 'page', id = uid()): Tab => ({ id, entries, at, view, state: 'idle', frame: 'unknown', moved: false, load: 0 })
const patch = (id: string, p: Partial<Tab>) => set({ tabs: get().tabs.map((t) => (t.id === id ? { ...t, ...p } : t)) })
const say = (note: string | null) => set({ note })

// ---------- persistence, separate for each account
export const rows = async (): Promise<BrowserRow[]> => (await (await getDb()).getAll('browser')).filter((r) => (r.owner ?? undefined) === owner())
export const put = async (...r: BrowserRow[]) => { try { const tx = (await getDb()).transaction('browser', 'readwrite'); for (const x of r) void tx.store.put(owner() ? { ...x, owner: owner() } : x); await tx.done } catch { /* storage full or unavailable: this visit still works */ } }
const drop = async (ids: string[]) => { const tx = (await getDb()).transaction('browser', 'readwrite'); for (const i of ids) void tx.store.delete(i); await tx.done }
let saving: ReturnType<typeof setTimeout> | undefined
const tabsRow = (): SavedTabs => ({ kind: 'tabs', id: `tabs:${scope()}`, tabs: get().tabs.map((t) => ({ id: t.id, entries: t.entries.slice(-20).map((e) => ({ ...e, url: e.kind === 'page' ? cleanUrl(e.url) : e.url })), at: Math.max(0, t.at - Math.max(0, t.entries.length - 20)), view: t.view })), active: Math.max(0, get().tabs.findIndex((t) => t.id === get().active)), at: Date.now() })
const keepTabs = () => { clearTimeout(saving); saving = setTimeout(() => { saving = undefined; if (get().prefs.startup === 'restore') void put(tabsRow()) }, 400) }

let loadedFor: string | null = null, loading: Promise<void> | null = null
export function loadBrowser(): Promise<void> {
  if (get().loaded && loadedFor === scope()) return Promise.resolve()
  return (loading ??= (async () => {
    const who = scope(), all = await rows().catch(() => []), raw = ((await getSettingsRaw().catch(() => ({} as Record<string, unknown>))).browser as Record<string, Partial<Prefs>> | undefined)?.[who]
    const prefs = { ...DEFAULTS, ...raw }; if (!SEARCH.some((x) => x.value === prefs.search)) prefs.search = DEFAULTS.search
    const by = (k: Saved['kind']) => (all.filter((r) => r.kind === k) as Saved[]).sort((a, b) => b.at - a.at), old = all.find((r) => r.kind === 'tabs') as SavedTabs | undefined
    let tabs: Tab[] = [], active = 0
    if (prefs.startup === 'restore' && old?.tabs.length) { tabs = old.tabs.slice(0, TABS).map((t) => blank(t.entries, t.at, t.view, t.id)); active = Math.min(old.active, tabs.length - 1) }
    if (!tabs.length) tabs = [blank()]
    dropAll(); if (loadedFor !== who) { clearSites(); contents.clear(); hits.clear() } loadedFor = who
    set({ loaded: true, prefs, bookmarks: by('bookmark'), history: by('history').slice(0, HISTORY), reading: by('reading'), tabs, active: tabs[active].id, alive: [], note: null })
    if (prefs.startup === 'homepage' && prefs.homepage) open(prefs.homepage)
  })().finally(() => { loading = null }))
}
useAuth.subscribe((a, b) => { if (get().loaded && a.user?.uid !== b.user?.uid) { set({ loaded: false, tabs: [], alive: [], bookmarks: [], history: [], reading: [] }); void loadBrowser() } })
export async function setPrefs(p: Partial<Prefs>) {
  set({ prefs: { ...get().prefs, ...p } }); const all = ((await getSettingsRaw()).browser as Record<string, Prefs>) ?? {}; await saveSettingsRaw({ browser: { ...all, [scope()]: get().prefs } })
  if (p.startup && p.startup !== 'restore') await drop([`tabs:${scope()}`]); if (p.saver) trim()
  if (p.temporary !== undefined || p.downloads !== undefined || p.popups !== undefined) reload()
}

// ---------- short-lived copies, bounded and only in memory
class Recent<V> { private m = new Map<string, V>(); constructor(private max: number) {} get(k: string) { const v = this.m.get(k); if (v !== undefined) { this.m.delete(k); this.m.set(k, v) } return v } set(k: string, v: V) { this.m.delete(k); this.m.set(k, v); while (this.m.size > this.max) this.m.delete(this.m.keys().next().value!) } clear() { this.m.clear() } get size() { return this.m.size } }
const contents = new Recent<PageContent>(8), hits = new Recent<Hit[]>(8), verdicts = new Recent<{ frame: Tab['frame']; title?: string }>(60)
export const cached = (url: string) => contents.get(cleanUrl(url))
export const cachedHits = (q: string) => hits.get(q)
export const cacheSizes = () => ({ pages: contents.size, searches: hits.size })
/** Gets a page's text once. Callers decide whether it is allowed. */
export async function readPage(url: string, signal: AbortSignal): Promise<PageContent> {
  const have = cached(url); if (have) return have
  const c = await provider().read(url, signal); if (signal.aborted) throw new BrowserError('stopped', 'Stopped.')
  contents.set(cleanUrl(url), c); return c
}

// ---------- loading
const jobs = new Map<string, AbortController>(), timers = new Map<string, ReturnType<typeof setTimeout>>()
const settle = (id: string) => { jobs.get(id)?.abort(); jobs.delete(id); clearTimeout(timers.get(id)); timers.delete(id) }
function dropAll() { for (const id of [...jobs.keys(), ...timers.keys()]) settle(id) }
/** How many pages may stay in memory at once. A phone with little memory keeps one. */
export function aliveLimit(saver = get().prefs.saver, memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 4) { return saver === 'save' || memory <= 2 ? 1 : saver === 'more' ? 4 : 2 }
function trim() {
  const keep = get().alive.filter((id) => get().tabs.some((t) => t.id === id)).slice(0, aliveLimit()), rest = get().alive.filter((id) => !keep.includes(id))
  for (const id of rest) { settle(id); patch(id, { state: 'idle', moved: false }) }
  if (rest.length || keep.length !== get().alive.length) set({ alive: keep })
}
async function load(id: string, how: 'keep' | 'fresh' | 'back' | 'forward' = 'keep') {
  settle(id); const tab = get().tabs.find((t) => t.id === id), e = entryOf(tab); if (!tab) return
  set({ alive: [id, ...get().alive.filter((x) => x !== id)] }); trim()
  if (id === get().active) set({ form: null })
  patch(id, { moved: false, anchor: undefined, long: undefined, message: undefined, load: tab.load + 1, state: e.kind === 'home' ? 'ready' : e.kind === 'search' ? 'loading' : 'checking' })
  if (e.kind === 'home') return
  const ac = new AbortController(); jobs.set(id, ac); const mine = () => jobs.get(id) === ac && !ac.signal.aborted
  try {
    if (e.kind === 'search') { if (!hits.get(e.url)) hits.set(e.url, await provider().search(e.url, ac.signal)); if (mine()) { patch(id, { state: 'ready' }); jobs.delete(id) } return }
    if (tab.view === 'read') { const c = await readPage(e.url, ac.signal); if (mine()) { retitle(id, e.url, c.title); patch(id, { state: 'ready' }); jobs.delete(id) } return }
    if (provider().load) { patch(id, { state: 'loading', frame: 'allowed' }); const got = await provider().load!(id, e.url, how, ac.signal); if (mine()) { jobs.delete(id); land(id, got.url, got.title); patch(id, { state: 'ready' }) } return }
    const key = e.url.replace(/[?#].*$/, ''); let v = verdicts.get(key)
    if (!v) { v = get().prefs.precheck ? await provider().check(e.url, ac.signal).catch((x: BrowserError) => { if (x.code === 'offline' || x.code === 'stopped') throw x; return { frame: 'unknown' as const, title: undefined } }) : { frame: 'unknown' }; if (v.frame !== 'unknown') verdicts.set(key, v) }
    if (!mine()) return
    jobs.delete(id); if (v.title) retitle(id, e.url, v.title)
    patch(id, { frame: v.frame, state: v.frame === 'denied' ? 'blocked' : 'loading' })
    if (v.frame !== 'denied') timers.set(id, setTimeout(() => { if (get().tabs.find((t) => t.id === id)?.state === 'loading') patch(id, { state: 'slow' }) }, 15_000))
  } catch (x) { if (!mine()) return; jobs.delete(id); const b = x instanceof BrowserError ? x : new BrowserError('failed', 'That page could not be opened.'); if (b.code !== 'stopped') patch(id, { state: 'error', message: b.message }) }
}
/** The frame finished something. The first time is our page; later times mean a link was followed inside, to an address we cannot see. */
const firstShown = new Map<string, number>()
export function frameLoaded(id: string) {
  const t = get().tabs.find((x) => x.id === id); if (!t) return
  clearTimeout(timers.get(id)); timers.delete(id)
  if (t.state === 'loading' || t.state === 'slow') { firstShown.set(id, Date.now()); patch(id, { state: 'ready' }) }
  // search pages send themselves on once after opening; nobody followed a link
  else if (embeds(entryOf(t).url) && Date.now() - (firstShown.get(id) ?? 0) < 4000) return
  else if (t.anchor && Date.now() - t.anchor.n < 5000) return; else if (t.state === 'ready' && !t.moved) patch(id, { moved: true })
}
/** Where a page really ended up after its own redirects. */
function land(id: string, url: string, title: string) { const t = get().tabs.find((x) => x.id === id); if (!t) return; if (/^https?:/.test(url)) patch(id, { entries: t.entries.map((e, i) => (i === t.at ? { kind: 'page', url, title: title || hostOf(url) } : e)) }); if (title) retitle(id, url, title); keepTabs() }
/** The live browser says a tab moved: a link was followed or the page changed its own address. Only a real browser can tell. */
export function followed(id: string, url: string, title: string) {
  const t = get().tabs.find((x) => x.id === id), e = entryOf(t); if (!t || e.kind !== 'page' || t.view !== 'page' || jobs.has(id) || !/^https?:/.test(url)) return
  if (url.replace(/#.*$/, '') === e.url.replace(/#.*$/, '')) { if (title && title !== e.title) retitle(id, e.url, title); return }
  const next: Entry = { kind: 'page', url, title: title || hostOf(url) }, entries = [...t.entries.slice(0, t.at + 1), next].slice(-50); patch(id, { entries, at: entries.length - 1 }); remember(next); keepTabs()
}
/** A site opened a tab of its own. */
export function adopted(id: string, url: string) { if (!get().tabs.some((t) => t.id === id)) { addTab({ ...blank([{ kind: 'page', url: /^https?:/.test(url) ? url : 'about:blank', title: hostOf(url) || 'New page' }], 0, 'page', id), state: 'ready', frame: 'allowed' }); set({ alive: [id, ...get().alive] }); keepTabs() } }
function retitle(id: string, url: string, title: string) {
  const t = get().tabs.find((x) => x.id === id); if (!t) return
  patch(id, { entries: t.entries.map((e) => (e.url === url && e.kind === 'page' ? { ...e, title } : e)) })
  const h = get().history.find((x) => x.url === cleanUrl(url)); if (h && h.title !== title) { const n = { ...h, title }; set({ history: get().history.map((x) => (x.id === h.id ? n : x)) }); void put(n) }
  keepTabs()
}
/** Loads the shown tab if it is resting. Called when the browser comes on screen. */
export const wake = () => { const t = activeTab(); if (t && (t.state === 'idle' || !get().alive.includes(t.id))) void load(t.id) }
/** Shows a page while Bobo goes through a site: same tab, same place in its history, nothing added to the person's. */
export function show(url: string, title: string) { const t = activeTab(), a = safeAddress(url); if (!t || 'reason' in a) return; patch(t.id, { entries: t.entries.map((e, i) => (i === t.at ? { kind: 'page', url: a.url, title } : e)), view: 'page' }); void load(t.id) }
export const setLong = (px: number) => { const t = activeTab(); if (t && !t.long) patch(t.id, { long: px }) }
export const fitOf = (t: Tab) => t.fit ?? autoFit(entryOf(t).url)
export const toggleFit = () => { const t = activeTab(); if (t) patch(t.id, { fit: fitOf(t) ? 0 : 980 }) }
export const setForm = (form: State['form']) => set({ form })
/** Moves the real page to one of its own sections. Following a page's own #section is the one kind of scrolling a frame allows from outside. */
export function toSection(url: string, id: string, at: number) { const t = activeTab(); if (t) provider().section?.(t.id, id); if (t) patch(t.id, { anchor: { url: url.replace(/#.*$/, ''), id, at, n: Date.now() } }) }
const keepNow = () => { if (!saving) return; clearTimeout(saving); saving = undefined; if (get().loaded && get().prefs.startup === 'restore') void put(tabsRow()) }
if (typeof window !== 'undefined') window.addEventListener('pagehide', keepNow)
/** The browser left the screen: every page is released. */
export function rest() { keepNow(); dropAll(); set({ alive: [], tabs: get().tabs.map((t) => ({ ...t, state: 'idle' as const, moved: false })) }) }

// ---------- what a person or Bobo can do
function visit(e: Entry) {
  const t = activeTab() ?? addTab(); const entries = [...t.entries.slice(0, t.at + 1), e].slice(-50)
  patch(t.id, { entries, at: entries.length - 1, view: 'page' }); say(null); keepTabs(); void load(t.id, 'fresh'); remember(e)
  return t.id
}
function remember(e: Entry) {
  if (e.kind === 'page' && get().prefs.history) { const url = cleanUrl(e.url), row: Saved = { kind: 'history', id: `h:${scope()}:${url}`, url, title: e.title, at: Date.now() }, all = [row, ...get().history.filter((h) => h.id !== row.id)], gone = all.slice(HISTORY); set({ history: all.slice(0, HISTORY) }); void put(row); if (gone.length) void drop(gone.map((g) => g.id)) }
}
function addTab(t = blank()) { const all = [...get().tabs, t]; if (all.length > TABS) { const old = all.find((x) => x.id !== get().active && x.id !== t.id)!; settle(old.id); all.splice(all.indexOf(old), 1) } set({ tabs: all, active: t.id }); return t }
/** Returns why not, or null when it is on its way. */
export function open(url: string, title?: string): string | null {
  const a = safeAddress(url); if ('reason' in a) { say(a.reason); return a.reason }
  visit({ kind: 'page', url: a.url, title: title ?? hostOf(a.url) }); return null
}
export function search(q: string, on?: string): 'here' | 'outside' {
  const by = on ?? get().prefs.search
  if (on && on !== 'list') { open(searchUrl(q, on), `${q} on ${on}`); return 'here' }
  if (by === 'bing' || by === 'google') { open(searchUrl(q, by), `${q.slice(0, 80)} – ${by === 'bing' ? 'Bing' : 'Google'}`); return 'here' }
  if (by !== 'list') { openOutside(searchUrl(q, by)); return 'outside' }
  visit({ kind: 'search', url: q.slice(0, 200), title: `Search: ${q.slice(0, 120)}` }); return 'here'
}
export function go(input: string) { const p = parseInput(input); if (!p) return; if ('url' in p) open(p.url); else search(p.q) }
/** Hands a page to the system browser. False when that was blocked. Hobbay has no view of it afterwards. */
export function openOutside(url: string): boolean {
  const w = window.open(url, '_blank'); if (!w) { say('Your browser blocked the new window. Allow pop-ups for Hobbay, or press the button again.'); return false }
  try { w.opener = null } catch { /* already separate */ } return true
}
export function step(by: -1 | 1): boolean {
  const t = activeTab(); if (!t) return false
  if (by < 0 && t.moved) { void load(t.id); return true }           // back from an unseen page is the last page we know
  const at = t.at + by; if (at < 0 || at >= t.entries.length) return false
  patch(t.id, { at, view: 'page' }); keepTabs(); void load(t.id, by < 0 ? 'back' : 'forward'); return true
}
export function reload() { const t = activeTab(); if (!t) return; const e = entryOf(t); if (e.kind === 'search') hits.clear(); if (t.view === 'read') contents.clear(); if (get().alive.includes(t.id)) void load(t.id, 'fresh') }
export function stopLoading() { const t = activeTab(); if (t && ['checking', 'loading', 'slow'].includes(t.state)) { settle(t.id); patch(t.id, { state: 'stopped' }) } }
export function home() { if (get().prefs.homepage) open(get().prefs.homepage); else visit(HOME) }
export function newTab(url?: string) { addTab(); if (url) open(url); else { keepTabs(); void load(get().active) } }
export function switchTab(id: string) { if (!get().tabs.some((t) => t.id === id)) return; set({ active: id, note: null }); if (get().alive.includes(id) && !provider().live) set({ alive: [id, ...get().alive.filter((x) => x !== id)] }); else void load(id); keepTabs() }
export function closeTab(id = get().active) {
  const i = get().tabs.findIndex((t) => t.id === id); if (i < 0) return
  settle(id); provider().closed?.(id); let tabs = get().tabs.filter((t) => t.id !== id); if (!tabs.length) tabs = [blank()]
  const active = get().active === id ? tabs[Math.min(i, tabs.length - 1)].id : get().active
  set({ tabs, active, alive: get().alive.filter((x) => x !== id) }); keepTabs(); wake()
}
export function setView(view: View) { const t = activeTab(); if (t && entryOf(t).kind === 'page' && t.view !== view) { patch(t.id, { view }); keepTabs(); void load(t.id) } }

// ---------- saved things
const list = { bookmark: 'bookmarks', reading: 'reading', history: 'history' } as const
export const isSaved = (kind: 'bookmark' | 'reading', url: string) => get()[list[kind]].some((b) => b.url === cleanUrl(url))
export function save(kind: 'bookmark' | 'reading', on = true): 'added' | 'removed' | 'nothing' {
  const e = entryOf(activeTab()); if (e.kind !== 'page') return 'nothing'
  const url = cleanUrl(e.url), id = `${kind[0]}:${scope()}:${url}`, rest = get()[list[kind]].filter((b) => b.id !== id)
  if (!on) { set({ [list[kind]]: rest }); void drop([id]); return 'removed' }
  const row: Saved = { kind, id, url, title: e.title, at: Date.now() }; set({ [list[kind]]: [row, ...rest] }); void put(row); return 'added'
}
export function removeSaved(s: Saved) { set({ [list[s.kind]]: get()[list[s.kind]].filter((x) => x.id !== s.id) }); void drop([s.id]) }
export async function clear(what: 'history' | 'bookmark' | 'reading' | 'cache' | 'all') {
  if (what === 'cache' || what === 'all') { contents.clear(); hits.clear(); verdicts.clear(); clearSites() }
  if (what === 'cache') return
  const kinds = what === 'all' ? ['history', 'bookmark', 'reading', 'tabs', 'task'] : what === 'history' ? ['history', 'task'] : [what]
  clearTimeout(saving); saving = undefined; await drop((await rows()).filter((r) => kinds.includes(r.kind)).map((r) => r.id))
  set({ ...(kinds.includes('history') ? { history: [] } : {}), ...(kinds.includes('bookmark') ? { bookmarks: [] } : {}), ...(kinds.includes('reading') ? { reading: [] } : {}) })
  if (what === 'all') { dropAll(); const t = blank(); set({ tabs: [t], active: t.id, alive: [] }); await setPrefs({ ...DEFAULTS }) }
}
