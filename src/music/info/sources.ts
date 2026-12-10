/**
 * The public services behind "About this song" (Wikidata is CC0, Wikipedia text CC BY-SA; no keys), and the one small
 * cache for what they answered. Nothing about you is sent: only names and article titles.
 */
import { useApp } from '@/store/app'
import { MetadataError } from '../soundtrack'

/** Whether Hobbay may look things up. */
export const mayFetch = () => !!useApp.getState().settings.agentAutoFetch && (typeof navigator === 'undefined' || navigator.onLine !== false)
/** Stops a lookup that isn't allowed or can't work, saying which. */
export function ensureFetch() {
  if (!useApp.getState().settings.agentAutoFetch) throw new MetadataError('Web Fetch is off, so only what is on this device is shown.')
  if (!mayFetch()) throw new MetadataError('You’re offline, so only what is on this device is shown.')
}

async function get<T>(url: string, who: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(url)
    // turned away for asking too quickly: wait as long as it says (within reason) and ask once more
    if (res.status === 429) { await new Promise((r) => setTimeout(r, Math.min(Number(res.headers.get('retry-after')) || 2, 5) * 1000)); res = await fetch(url) }
  } catch { throw new MetadataError(`I couldn’t reach ${who}. Check your internet connection and try again.`) }
  if (res.status === 404) return {} as T
  if (!res.ok) throw new MetadataError(res.status === 429 ? `${who} asked me to slow down. Try again in a minute.` : `${who} answered with an error (${res.status}).`)
  const body = (await res.json()) as T & { error?: { code?: string } }
  // Wikimedia can refuse inside a normal answer: that is a failure, not "nothing found"
  if (body.error?.code) throw new MetadataError(/ratelimit|maxlag/i.test(body.error.code) ? `${who} asked me to slow down. Try again in a minute.` : `${who} couldn’t answer that just now.`)
  return body
}
export const wikidataApi = <T>(params: Record<string, string>) => get<T>(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ format: 'json', origin: '*', ...params })}`, 'Wikidata')
export const wikipediaApi = <T>(params: Record<string, string>) => get<T>(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params })}`, 'Wikipedia')
export const sparql = <T>(query: string) => get<T>(`https://query.wikidata.org/sparql?${new URLSearchParams({ format: 'json', query })}`, 'Wikidata')

/** The article's opening paragraphs, or nothing for a "may refer to" page. */
export async function summary(page: string): Promise<string | undefined> {
  const r = await get<{ type?: string; extract?: string }>(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(page.replace(/ /g, '_'))}`, 'Wikipedia')
  return r.type === 'disambiguation' ? undefined : r.extract || undefined
}

// ---------------------------------------------------------------- cache
const KEY = 'gm-music-info'
const TTL = 30 * 86400_000
const MAX = 120
type Store = Record<string, { at: number; v: unknown }>
const read = (): Store => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Store } catch { return {} } }

/** A saved answer, if there is one. `stale` accepts an old one (offline). */
export function recall<T>(id: string, stale = false): T | undefined {
  const hit = read()[id]
  return hit && (stale || Date.now() - hit.at < TTL) ? (hit.v as T) : undefined
}
export function remember<T>(id: string, v: T): T {
  const all = read()
  all[id] = { at: Date.now(), v }
  const keys = Object.keys(all)
  if (keys.length > MAX) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - MAX)) delete all[k]
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* storage full: asked again next time */ }
  return v
}
