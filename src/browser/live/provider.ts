/** The live browser as Hobbay's browser engine. Pages open in a real browser on this computer; what is on them is looked at, not guessed. */
import { webProvider } from '../provider'
import type { BrowserProvider, PageContent } from '../types'
import { call } from './client'
import type { Act, Look } from './types'

/** The last look at each tab. A command names the look it was based on, so an old one can never press the wrong thing. */
const looks = new Map<string, Look>()
export const lastLook = (tab: string) => looks.get(tab)
const kept = (tab: string, p: Look) => { looks.set(tab, p); while (looks.size > 12) looks.delete(looks.keys().next().value!); return p }
export async function look(tab: string, signal: AbortSignal, settle = true): Promise<Look> { return kept(tab, (await call<{ page: Look }>({ cmd: 'look', tab, settle }, signal)).page) }
export async function act(tab: string, m: Record<string, unknown>, signal: AbortSignal): Promise<Act> { const r = await call<Act>({ tab, snap: lastLook(tab)?.snap, ...m }, signal); kept(tab, r.page); return r }
export const toContent = (p: Look): PageContent => ({ url: p.url, title: p.title, description: p.description, blocks: p.blocks, links: p.links.map(({ text, url }) => ({ text, url })), contacts: p.contacts, forms: p.forms.filter((f) => f.fields.length).map((f) => ({ method: f.method, action: f.action, fields: f.fields })) })

export const liveProvider: BrowserProvider = {
  id: 'live', name: 'Live browser on this computer', live: true,
  caps: (e) => ({ read: e.kind !== 'home', scroll: true, links: true, operate: e.kind === 'page' }),
  check: (url) => Promise.resolve({ frame: 'allowed', url }),
  async load(tab, url, how, signal) { const { page } = await call<{ page: Look }>({ cmd: 'open', tab, url, ...(how === 'keep' ? { keep: true } : how === 'fresh' ? {} : { how }) }, signal); kept(tab, page); return { url: page.url, title: page.title } },
  closed(tab) { looks.delete(tab); void call({ cmd: 'close', tab }).catch(() => undefined) },
  section(tab, id) { void call({ cmd: 'section', tab, id }).catch(() => undefined) },
  async read(url, signal) { return toContent(await call<Look>({ cmd: 'read', url }, signal)) },
  search: (q, signal) => webProvider.search(q, signal),
  surface: () => import('./LiveSurface'),
}
