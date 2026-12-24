/**
 * The provider in use: website frames, plus Hobbay's server for the three things a frame cannot do (tell whether a site allows
 * framing, read a public page's text, search). It cannot see or operate the inside of a frame: the browser forbids that.
 */
import { browserIO } from '@/research/engine'
import { cleanUrl, embeds, frameSrc, hostOf } from './url'
import { BrowserError, type BrowserProvider, type Hit, type PageContent } from './types'

async function get(path: string, signal: AbortSignal): Promise<{ status: number; body: Record<string, unknown> | null }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new BrowserError('offline', 'You appear to be offline.')
  if (signal.aborted) throw new BrowserError('stopped', 'Stopped.')
  let off = () => { /* */ }
  try { return await Promise.race([browserIO.json(path) as Promise<{ status: number; body: Record<string, unknown> | null }>, new Promise<never>((_, rej) => { const f = () => rej(new BrowserError('stopped', 'Stopped.')); signal.addEventListener('abort', f, { once: true }); off = () => signal.removeEventListener('abort', f) })]) }
  catch (e) { throw e instanceof BrowserError ? e : new BrowserError('network', 'Hobbay’s server could not be reached. Check your connection.') } finally { off() }
}
const SLOW_DOWN = 'That was a lot of pages in a short time. Try again in a minute.'

export const webProvider: BrowserProvider = {
  id: 'web', name: 'Website frames',
  caps: (e, view) => (e.kind === 'page' ? { read: true, scroll: view === 'read', links: view === 'read', operate: false } : { read: e.kind === 'search', scroll: true, links: e.kind === 'search', operate: false }),
  async check(url, signal) {
    if (frameSrc(url).player || embeds(url)) return { frame: 'allowed', url }
    // only the site and path are asked about; whatever follows the ? stays on this device
    const u = new URL(url), r = await get(`/api/page?frame=1&url=${encodeURIComponent(u.origin + u.pathname)}`, signal), b = r.body
    if (r.status !== 200 || b?.state !== 'ok') return { frame: 'unknown', url }
    return { frame: b.frame === 'allowed' || b.frame === 'denied' ? b.frame : 'unknown', url, title: typeof b.title === 'string' ? b.title : undefined }
  },
  async read(url, signal) {
    const r = await get(`/api/page?url=${encodeURIComponent(cleanUrl(url))}`, signal), b = r.body as { state?: string; reason?: string; title?: string; url?: string; text?: string; blocks?: PageContent['blocks']; links?: PageContent['links']; contacts?: string[]; description?: string; forms?: PageContent['forms'] } | null
    if (r.status === 429) throw new BrowserError('busy', SLOW_DOWN)
    if (r.status === 404 || r.status === 501 || !b) throw new BrowserError('unsupported', 'Reading pages is not available on this copy of Hobbay.')
    if (b.state !== 'ok') throw new BrowserError('unreadable', `${hostOf(url)}’s text can’t be read here: ${b.reason ?? 'the page did not answer.'}`)
    const blocks = b.blocks?.length ? b.blocks : (b.text ?? '').split('\n').filter(Boolean).map((text) => ({ text }))
    return { url: b.url ?? url, title: b.title ?? hostOf(url), blocks, links: (b.links ?? []).filter((l) => /^https?:\/\//.test(l.url)).slice(0, 200), contacts: b.contacts ?? [], description: b.description, forms: b.forms ?? [] }
  },
  async search(q, signal): Promise<Hit[]> {
    const r = await get(`/api/search?${new URLSearchParams({ q: q.slice(0, 200), count: '10', safe: 'moderate' })}`, signal)
    if (r.status === 429) throw new BrowserError('busy', SLOW_DOWN)
    if (r.status !== 200) throw new BrowserError('search', 'Hobbay’s own search has nothing for this. You can search in your system browser instead.')
    return ((r.body?.results ?? []) as Hit[]).filter((x) => /^https?:\/\//.test(x.url)).map((x) => ({ title: x.title, url: x.url, snippet: x.snippet ?? '' }))
  },
  surface: () => import('./ui/FrameSurface'),
}
let current: BrowserProvider = webProvider
export const provider = () => current
/** Swaps the engine: a future runtime, or a scripted one in tests. */
export const setProvider = (p: BrowserProvider | null) => { current = p ?? webProvider }
