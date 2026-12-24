/**
 * The in-app browser: what Hobbay can do on its own, without the companion. It fetches a public page through Hobbay's own server
 * and shows its text and links. It has no sign-ins, runs no scripts, and cannot press buttons or fill forms.
 */
import { create } from 'zustand'
import { browserIO, domainOf } from '@/research/engine'
import { researchPrefs } from '@/research/prefs'
import { confirmFromUser } from '../engine'
import { BrowserError, type Backend, type El, type Snapshot } from './types'

interface Page { url: string; title: string; nodes: El[] }
interface ReaderState { stack: Page[]; at: number; busy: boolean; usedAt: number }
export const useReader = create<ReaderState>(() => ({ stack: [], at: -1, busy: false, usedAt: 0 }))
export const readerPage = (): Page | undefined => { const s = useReader.getState(); return s.stack[s.at] }
const NEEDS = 'That needs real Chrome, which the in-app browser is not. Connect Hobbay Companion in Settings → Chromium Control.'

async function get(path: string, signal?: AbortSignal) {
  if (!researchPrefs().enabled) throw new BrowserError('disabled', 'Web research is switched off in Settings, so nothing was opened.')
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new BrowserError('offline', 'You appear to be offline.')
  useReader.setState({ busy: true })
  try {
    const r = await browserIO.json(path); if (signal?.aborted) throw new BrowserError('stopped', 'Stopped.')
    return r
  } catch (e) { throw e instanceof BrowserError ? e : new BrowserError('network', 'The page could not be reached. Check your connection.') } finally { useReader.setState({ busy: false }) }
}
function push(p: Page) { const s = useReader.getState(), stack = [...s.stack.slice(0, s.at + 1), p].slice(-30); useReader.setState({ stack, at: stack.length - 1, usedAt: Date.now() }) }

async function load(url: string, signal?: AbortSignal): Promise<Page> {
  const r = await get(`/api/page?url=${encodeURIComponent(url)}`, signal), b = r.body as { state?: string; reason?: string; title?: string; text?: string; url?: string; links?: { text: string; url: string }[] } | null
  if (r.status === 404 || r.status === 501 || !b) throw new BrowserError('unsupported', 'The in-app browser is not available on this site.')
  if (b.state !== 'ok' || !b.text) throw new BrowserError('page', `${domainOf(url)} could not be read here: ${b.reason ?? 'the page did not answer.'}`)
  const links = (b.links ?? []).filter((l) => /^https?:\/\//.test(l.url)).slice(0, 80)
  return { url: b.url ?? url, title: b.title ?? domainOf(url), nodes: [...b.text.split('\n').map((n): El => ({ t: 'text', n })), ...links.map((l, i): El => ({ r: String(i), t: 'link', n: l.text, u: l.url }))] }
}
export async function readerOpen(url: string, signal?: AbortSignal) { push(await load(url, signal)) }
export async function readerSearch(q: string, signal?: AbortSignal) {
  const r = await get(`/api/search?${new URLSearchParams({ q: q.slice(0, 200), count: '8', safe: researchPrefs().safe })}`, signal)
  const list = (r.body as { results?: { title: string; url: string; snippet: string }[] } | null)?.results
  if (r.status !== 200 || !list?.length) throw new BrowserError('search', r.status === 429 ? 'The search service asked Hobbay to slow down. Try again in a minute.' : 'The in-app browser found no results for that here.')
  push({ url: `search:${q}`, title: `Search: ${q}`, nodes: list.flatMap((x, i): El[] => [{ r: String(i), t: 'link', n: x.title, u: x.url }, { t: 'text', n: x.snippet }]) })
}
export function readerStep(by: -1 | 1): boolean { const s = useReader.getState(), to = s.at + by; if (to < 0 || to >= s.stack.length) return false; useReader.setState({ at: to, usedAt: Date.now() }); return true }

export const readerBackend: Backend = {
  kind: 'reader',
  async begin() { /* nothing to bring to the front */ }, async end() { useReader.setState({ usedAt: Date.now() }) }, say() { /* Hobbay itself is on screen */ },
  async observe() {
    const p = readerPage(); if (!p) return { snap: '0', host: '', url: '', title: '', nodes: [] }
    return { snap: String(useReader.getState().at), host: p.url.startsWith('search:') ? 'search' : domainOf(p.url), url: p.url, title: p.title, nodes: p.nodes } satisfies Snapshot
  },
  async act(cmd, p, signal) {
    switch (cmd) {
      case 'open': { const q = /^https:\/\/www\.google\.com\/search\?q=([^&]+)/.exec(String(p.url)); if (q) await readerSearch(decodeURIComponent(q[1].replace(/\+/g, ' ')), signal); else await readerOpen(String(p.url), signal); return {} }
      case 'click': { const el = readerPage()?.nodes.find((n) => n.r === p.ref); if (!el?.u) throw new BrowserError('gone', 'That is no longer on the page.'); await readerOpen(el.u, signal); return {} }
      case 'nav': {
        if (p.what === 'reload') { const c = readerPage(); if (!c) throw new BrowserError('nowhere', 'No page is open.'); if (c.url.startsWith('search:')) return {}; const s = useReader.getState(), fresh = await load(c.url, signal); useReader.setState({ stack: s.stack.map((x, i) => (i === s.at ? fresh : x)) }); return {} }
        if (!readerStep(p.what === 'back' ? -1 : 1)) throw new BrowserError('nowhere', `There is no page to go ${String(p.what)} to.`); return {}
      }
      case 'scroll': return { moved: false }      // the whole page was already read
      default: throw new BrowserError('needs_companion', NEEDS)
    }
  },
  ask: (text, signal) => confirmFromUser(text, signal),
}
