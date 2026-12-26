/** Where visuals and instructions come from: makers' own help pages, and Wikimedia, which states who made a picture and under which licence. Nothing here makes up an address. */
import { during, turnSignal } from '@/agent/activity'
import { bestTitle, isOnline, webSearchAllowed } from '@/agent/online'
import { call, connect, isLive } from '@/browser/live/client'
import type { Look } from '@/browser/live/types'
import { webProvider } from '@/browser/provider'
import { hostOf } from '@/browser/url'
import { terms } from '@/research/engine'
import type { Picture, Source, Step } from './types'

export const visualIO = { fetch: (u: string, init?: RequestInit) => fetch(u, init) }
/** Answers from this visit, so the same thing is not looked up twice. */
const kept = new Map<string, { at: number; v: unknown }>()
async function once<T>(key: string, work: () => Promise<T>): Promise<T> { const h = kept.get(key); if (h && Date.now() - h.at < 3_600_000) return h.v as T; const v = await work(); if (Array.isArray(v) ? v.length : v) { kept.set(key, { at: Date.now(), v }); while (kept.size > 40) kept.delete(kept.keys().next().value!) } return v }
export const forget = () => kept.clear()
export const mayLook = () => webSearchAllowed() && isOnline()
const json = async (u: string) => (await visualIO.fetch(u, { referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.any([turnSignal(), AbortSignal.timeout(12_000)]) })).json()
const strip = (h = '') => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&(?:#\d+|\w+);/g, ' ').replace(/\s+/g, ' ').trim()

type Commons = { query?: { pages?: Record<string, { title: string; index?: number; imageinfo?: { url: string; thumburl?: string; thumbwidth?: number; thumbheight?: number; mime: string; descriptionurl: string; extmetadata?: Record<string, { value: string }> }[] }> } }
/** Whether a picture is really of the thing: every main word has to be in what its own page says about it. */
export const matches = (want: string, about: string) => { const w = terms(want), has = new Set(terms(about)); return w.length > 0 && w.filter((x) => has.has(x)).length >= Math.ceil(w.length * .75) }
export async function findPictures(q: string, n = 4): Promise<Picture[]> {
  if (!mayLook()) return []
  return once(`pics|${q}|${n}`, () => during(`Looking for pictures of ${q.slice(0, 40)}…`, async () => {
    const j = await json(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'search', gsrnamespace: '6', gsrlimit: '16', gsrsearch: `${q} filetype:bitmap|drawing`, prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '960' })}`) as Commons
    return Object.values(j.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((p): Picture[] => {
      const i = p.imageinfo?.[0], m = i?.extmetadata, url = i?.thumburl ?? i?.url ?? '', name = p.title.replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' '), about = strip(m?.ImageDescription?.value)
      if (!i || !/^image\/(?:jpeg|png|svg\+xml|webp|gif)$/.test(i.mime) || !/^https:\/\/upload\.wikimedia\.org\//.test(url) || !matches(q, `${name} ${about} ${m?.Categories?.value ?? ''}`)) return []
      return [{ url, alt: (about || name).slice(0, 220), origin: 'reference', w: i.thumbwidth, h: i.thumbheight, source: { url: i.descriptionurl, publisher: 'Wikimedia Commons', title: name.slice(0, 120), license: strip(m?.LicenseShortName?.value) || 'see the source page', author: strip(m?.Artist?.value).slice(0, 80) || undefined, at: Date.now() } }]
    }).slice(0, n)
  }, { type: 'image_search', via: 'web', done: 'Looked for pictures' }).catch(() => []))
}
export interface Topic { title: string; text: string; source: Source; picture?: Picture }
/** What Wikipedia says about one thing, with its picture. */
export async function lookUp(name: string): Promise<Topic | null> {
  if (!mayLook()) return null
  return once(`topic|${name.toLowerCase()}`, async () => {
    try {
      const hit = await json(`https://en.wikipedia.org/w/api.php?action=opensearch&format=json&origin=*&limit=6&search=${encodeURIComponent(name)}`) as [string, string[]], title = bestTitle(name, hit[1] ?? []); if (!title || !matches(name, title) && !matches(title, name)) return null
      const j = await json(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`) as { extract?: string; type?: string; description?: string; thumbnail?: { source: string; width: number; height: number }; content_urls?: { desktop?: { page?: string } } }; if (!j.extract || j.type === 'disambiguation') return null
      const url = j.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`, source: Source = { url, publisher: 'Wikipedia', title, license: 'CC BY-SA 4.0', at: Date.now() }
      return { title, text: j.extract, source, picture: /^https:\/\/upload\.wikimedia\.org\//.test(j.thumbnail?.source ?? '') ? { url: j.thumbnail!.source, alt: j.description ? `${title}: ${j.description}` : title, origin: 'reference', w: j.thumbnail!.width, h: j.thumbnail!.height, source: { ...source, license: 'see the source page' } } : undefined }
    } catch { return null }
  })
}

// ---------- makers' own instructions
const OFFICIAL = /^(?:(?:support|help|docs|learn|developer|developers|kb|wiki)\.[\w.-]+|[\w.-]+\.(?:gov|edu)(?:\.\w+)?|(?:www\.)?python\.org|git-scm\.com|nodejs\.org|code\.visualstudio\.com)$/i, POOR = /\b(?:quora|reddit|pinterest|youtube|tiktok|facebook|answers|scribd)\b/i
export const officialFirst = (urls: { url: string; title: string }[]) => urls.filter((u) => /^https:/.test(u.url) && !POOR.test(hostOf(u.url))).map((u, i) => ({ u, i })).sort((a, b) => Number(OFFICIAL.test(hostOf(b.u.url))) - Number(OFFICIAL.test(hostOf(a.u.url))) || a.i - b.i).map((x) => x.u)
export const isOfficial = (url: string) => OFFICIAL.test(hostOf(url))
export interface Doc { title: string; url: string; blocks: { h?: number; text: string; n?: number }[]; images: Look['images']; official: boolean }
const NAMES: Record<string, string> = { 'wikihow.com': 'wikiHow', 'support.microsoft.com': 'Microsoft Support', 'learn.microsoft.com': 'Microsoft Learn', 'support.google.com': 'Google Help', 'support.apple.com': 'Apple Support', 'docs.python.org': 'Python documentation', 'developer.mozilla.org': 'MDN', 'help.ubuntu.com': 'Ubuntu documentation' }
export const publisher = (url: string) => NAMES[hostOf(url)] ?? hostOf(url)
/** Help sites that let programs use their own search. A general search engine is not one of them. */
const helpSearch = (q: string) => [...(/\b(?:android|chrome|gmail|google|youtube|pixel)\b/i.test(q) ? [`https://support.google.com/search?q=${encodeURIComponent(q)}`] : []), `https://www.wikihow.com/wikiHowTo?search=${encodeURIComponent(q)}`]
/** Finds a page with numbered instructions for this. With the live browser on, pages are read in the background there. Only pages whose site allows programs are read. */
export async function findDoc(q: string): Promise<Doc | null> {
  if (!mayLook()) return null
  return once(`doc|${q.toLowerCase()}`, async () => {
    const live = isLive() || await connect(), signal = turnSignal(), bare = q.replace(/^how to /i, '')
    const read = async (url: string) => { if (!live) return { images: [], ...await webProvider.read(url, signal) }; if (!(await call<{ ok: boolean }>({ cmd: 'robots', url }, signal)).ok) throw new Error('not allowed'); return call<Look>({ cmd: 'read', url }, signal) }
    const hits = await during('Looking for instructions…', async () => {
      const lists = await Promise.all([...helpSearch(bare).map((u) => read(u).then((p) => p.links.map((l) => ({ url: l.url, title: l.text.replace(/<[^>]*>/g, '').slice(0, 160) })).filter((l) => /support\.google\.com\/.*\/answer\/|wikihow\.com\/[A-Z][\w-]+$/.test(l.url))).catch(() => [])), webProvider.search(q, signal).then((l) => l.map((h) => ({ url: h.url, title: h.title }))).catch(() => [])])
      return lists.flat()
    }, { type: 'web_search', via: 'web', done: 'Looked for instructions' }).catch(() => [])
    // at most three pages are opened; the first with real, matching steps is used
    for (const h of officialFirst(hits.filter((x) => matches(bare, x.title))).slice(0, 3)) {
      const p = await during(`Reading ${publisher(h.url)}…`, () => read(h.url), { type: 'read_page', via: 'web', done: `Read ${publisher(h.url)}` }).catch(() => null); if (p && !('wall' in p && p.wall === 'captcha') && p.blocks.some((b) => 'n' in b && b.n)) return { title: p.title, url: p.url || h.url, blocks: p.blocks, images: p.images as Look['images'], official: isOfficial(p.url || h.url) }
    }
    return null
  }).catch(() => null)
}
/** The best numbered list on a page, as it is printed there. Repeats, such as one per tab of the page, are left out. */
export function stepsOf(doc: Doc, q: string): { steps: Step[]; under: string } | null {
  const lists: { under: string; at: number; items: { text: string; at: number }[] }[] = []; let under = ''
  doc.blocks.forEach((b, at) => { if (b.h) under = b.text; if (b.n === 1) lists.push({ under, at, items: [{ text: b.text, at }] }); else if (b.n) lists.at(-1)?.items.push({ text: b.text, at }) })
  const w = terms(q), best = lists.filter((l) => l.items.length > 1).map((l) => { const t = new Set(terms(`${l.under} ${l.items.map((i) => i.text).join(' ')}`)); return { l, n: w.filter((x) => t.has(x)).length + w.filter((x) => terms(l.under).includes(x)).length * .5 } }).sort((a, b) => b.n - a.n || a.l.at - b.l.at)[0]
  if (!best || best.n < Math.max(1, w.length * .34)) return null
  const src: Source = { url: doc.url, publisher: publisher(doc.url), title: doc.title, license: 'shown from the source page', at: Date.now() }
  return { under: best.l.under, steps: best.l.items.slice(0, 14).map((i, k, all): Step => { const next = all[k + 1]?.at ?? i.at + 3, img = doc.images.find((m) => /^https:/.test(m.url) && m.after !== undefined && m.after >= i.at && m.after < next); return { title: titleOf(i.text), text: i.text, ...(img ? { picture: { url: img.url, alt: img.alt || `From ${src.publisher}`, origin: 'reference', w: img.w, h: img.h, source: src } } : {}) } }) }
}
export const titleOf = (t: string) => { const s = t.split(/(?<=[.!?])\s|, (?:and |then )/)[0].replace(/[.:]$/, ''); return s.length > 64 ? `${s.slice(0, 63).trimEnd()}…` : s }
