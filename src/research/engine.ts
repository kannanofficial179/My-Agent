/**
 * Live research: search → read pages → compare → a cited answer.
 * The answer is assembled from sentences that really appear in the sources (nothing is generated), each marked with the
 * sources that say it. Page text is untrusted data: it is only ever shown as plain text and never followed as instructions.
 */
import { newId } from '@/lib/game'
import { DEFAULT_PREFS, DEPTH, type AnswerPoint, type Conflict, type Research, type ResearchPrefs, type Source } from './types'

export interface IO { json: (url: string) => Promise<{ status: number; body: unknown }> }
export const browserIO: IO = { async json(url) { const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }); return { status: r.status, body: await r.json().catch(() => null) } } }

const STOP = new Set('the and for are but not you your with that this from what when where which who whom how why can could should would will have has had was were been being about into over under than then them they their there here also just more most some such only very does did doing done its our out off any all too use used using get got make made best way ways tell show give find'.split(' '))
/** A rough stem, so “sleeping” matches “sleep”. Only for matching, never shown. */
const stem = (w: string) => (w.length > 5 ? w.replace(/(?:ing|ed|es|s)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w)
export const terms = (s: string) => [...new Set(s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map(stem))]
export const domainOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }
const time = (d?: string) => { const t = d ? Date.parse(d) : NaN; return Number.isFinite(t) ? t : undefined }

/** Searches to run, from the question. Variants only reword it; they never add claims. */
export function expandQueries(q: string, depth: ResearchPrefs['depth'], recent: boolean, year = new Date().getFullYear()): string[] {
  const base = q.trim().replace(/\s+/g, ' ').replace(/[?!.]+$/, '')
  const out = [base]
  if (DEPTH[depth].queries > 1) out.push(recent ? `${base} ${year}` : `${base} explained`)
  if (DEPTH[depth].queries > 2) out.push(recent ? `${base} latest news` : `${base} guide`)
  return out
}

interface Hit { title: string; url: string; snippet: string; published?: string; thumbnail?: string }
/** Ranks results: found by more of the searches, preferred sites, newer, and a spread across different sites. */
export function rank(hits: (Hit & { seen: number })[], prefs: ResearchPrefs, now = Date.now()): Hit[] {
  const per = new Map<string, number>(); const out: Hit[] = []
  const score = (h: Hit & { seen: number }) => h.seen * 2 + (prefs.preferred.some((p) => domainOf(h.url).endsWith(p.toLowerCase())) ? 3 : 0) + (prefs.recent && time(h.published) ? Math.max(0, 2 - (now - time(h.published)!) / (365 * 864e5)) : 0)
  for (const h of [...hits].sort((a, b) => score(b) - score(a))) { const d = domainOf(h.url); if ((per.get(d) ?? 0) >= 2) continue; per.set(d, (per.get(d) ?? 0) + 1); out.push(h) }
  return out
}

const sentences = (t: string) => t.split(/\n+/).flatMap((p) => p.split(/(?<=[.!?])\s+(?=[A-Z0-9“"])/)).map((s) => s.trim()).filter((s) => s.length >= 40 && s.length <= 320 && !/cookie|subscribe|sign up|all rights reserved|privacy policy|javascript/i.test(s))
const nums = (s: string) => new Set(s.match(/\d[\d,.]*\d|\d/g) ?? [])
const jacc = (a: Set<string>, b: Set<string>) => { const i = [...a].filter((x) => b.has(x)).length; return i / (a.size + b.size - i || 1) }

/** Picks up to five sentences that answer the question, merging near-identical ones into one point with several sources. */
export function buildAnswer(query: string, sources: Source[], limit = 5): { answer: AnswerPoint[]; conflicts: Conflict[] } {
  const q = terms(query); if (!q.length) return { answer: [], conflicts: [] }
  const cand: { s: string; n: number; score: number; set: Set<string> }[] = []
  for (const src of sources) {
    const body = src.state === 'ok' && src.text ? src.text : src.snippet
    for (const s of sentences(body).slice(0, 80)) {
      const set = new Set(terms(s)); const hit = q.filter((t) => set.has(t)).length
      if (hit < Math.min(2, q.length)) continue
      cand.push({ s, n: src.n, score: hit / q.length + Math.min(0.2, hit * 0.03) + (src.state === 'ok' ? 0.05 : 0), set })
    }
  }
  const points: { text: string; sources: Set<number>; set: Set<string>; score: number }[] = []
  for (const c of cand.sort((a, b) => b.score - a.score)) {
    // the same sentence from two sources is one point; the same sentence with different figures is a disagreement and stays two
    const cn = nums(c.s); const dup = points.find((p) => jacc(p.set, c.set) > 0.6 && (!cn.size || !nums(p.text).size || [...cn].every((x) => nums(p.text).has(x))))
    if (dup) { dup.sources.add(c.n); dup.score += 0.2; continue }
    if (points.filter((p) => p.sources.has(c.n)).length >= 2) continue
    if (points.length < limit + 3) points.push({ text: c.s, sources: new Set([c.n]), set: c.set, score: c.score })
  }
  const top = points.sort((a, b) => b.score - a.score).slice(0, limit)
  const conflicts: Conflict[] = []
  for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
    const a = top[i], b = top[j]; const na = nums(a.text), nb = nums(b.text)
    const shared = [...a.set].filter((x) => b.set.has(x)).length
    if (shared >= 3 && na.size && nb.size && ![...na].some((x) => nb.has(x)) && ![...a.sources].some((x) => b.sources.has(x)))
      conflicts.push({ a: [...a.sources][0], b: [...b.sources][0], note: `Sources give different figures (${[...na].slice(0, 2).join(', ')} vs ${[...nb].slice(0, 2).join(', ')}). Check both before relying on either.` })
  }
  return { answer: top.map((p) => ({ text: p.text, sources: [...p.sources].sort((x, y) => x - y) })), conflicts }
}

/** Searches that other results suggest. They are the titles of different results, so each one comes from a real page. */
export const relatedFrom = (query: string, sources: Source[]) => [...new Set(sources.map((s) => s.title.replace(/\s*[|\-–—:]\s*[^|\-–—:]{0,30}$/, '').trim()).filter((t) => t.length > 12 && t.length < 90 && t.toLowerCase() !== query.toLowerCase()))].slice(0, 4)

export class ResearchError extends Error { constructor(message: string, readonly kind: 'disabled' | 'offline' | 'empty' | 'limit') { super(message) } }
let lastCall = 0; const MIN_GAP = 800
const cache = new Map<string, { at: number; r: Research }>()
export const clearResearchCache = () => cache.clear()

async function wikipedia(q: string, io: IO, prefs: ResearchPrefs): Promise<Source[]> {
  const lang = /^[a-z]{2}$/.test(prefs.language) ? prefs.language : 'en'
  const s = await io.json(`https://${lang}.wikipedia.org/w/api.php?action=opensearch&format=json&origin=*&limit=3&search=${encodeURIComponent(q)}`)
  const titles = ((s.body as [string, string[]] | null)?.[1] ?? []).slice(0, 3)
  const out: Source[] = []
  for (const t of titles) {
    const r = await io.json(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`)
    const j = r.body as { extract?: string; timestamp?: string; thumbnail?: { source?: string }; content_urls?: { desktop?: { page?: string } } } | null
    if (j?.extract) out.push({ n: out.length + 1, title: t, url: j.content_urls?.desktop?.page ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(t)}`, domain: `${lang}.wikipedia.org`, snippet: j.extract.slice(0, 300), published: j.timestamp, thumbnail: j.thumbnail?.source, state: 'ok', text: j.extract })
  }
  return out
}

export type ResearchEvent = { kind: 'search'; query: string } | { kind: 'found'; count: number } | { kind: 'read'; domain: string; read: number; of: number } | { kind: 'compare'; count: number; tried: number }
export async function research(query: string, prefs: ResearchPrefs = DEFAULT_PREFS, io: IO = browserIO, o: { online?: boolean; now?: number; onStep?: (s: string) => void; /** What really happened, for the chat's status line. */ onEvent?: (e: ResearchEvent) => void } = {}): Promise<Research> {
  const step = o.onStep ?? (() => undefined); const event = o.onEvent ?? (() => undefined); const now = o.now ?? Date.now()
  const q = query.trim().slice(0, 200)
  if (!prefs.enabled) throw new ResearchError('Web research is switched off, so I haven’t looked anything up. Turn it on in the research settings if you want live results.', 'disabled')
  if (!q) throw new ResearchError('What should I research?', 'empty')
  if (o.online === false || (o.online === undefined && typeof navigator !== 'undefined' && navigator.onLine === false)) throw new ResearchError('You appear to be offline, so I can’t do live research. Nothing was searched.', 'offline')
  const key = JSON.stringify([q, prefs.depth, prefs.language, prefs.safe, prefs.recent, prefs.preferred]); const hit = cache.get(key)
  if (hit && now - hit.at < 10 * 60_000) return { ...hit.r, notes: [...hit.r.notes, 'Shown from a search made a few minutes ago.'] }
  const wait = MIN_GAP - (Date.now() - lastCall); if (wait > 0 && o.now === undefined) await new Promise((r) => setTimeout(r, wait)); lastCall = Date.now()

  const notes: string[] = []; const queries = expandQueries(q, prefs.depth, prefs.recent, new Date(now).getFullYear())
  const found = new Map<string, Hit & { seen: number }>(); let mode: Research['mode'] = 'live'; let limited = false
  for (const sq of queries) {
    step(`Searching: ${sq}`); event({ kind: 'search', query: sq })
    const params = new URLSearchParams({ q: sq, count: '8', lang: prefs.language, safe: prefs.safe, ...(prefs.recent ? { fresh: 'year' } : {}) })
    let res: { status: number; body: unknown }
    try { res = await io.json(`/api/search?${params}`) } catch { notes.push('The search service could not be reached.'); continue }
    if (res.status === 501 || res.status === 404 || (res.body as { configured?: boolean } | null)?.configured === false) { mode = 'wikipedia'; break }
    if (res.status === 429) { limited = true; notes.push(`The search provider asked Hobbay to slow down. Try again in ${(res.body as { retryAfter?: number } | null)?.retryAfter ?? 'a few'} seconds.`); break }
    if (res.status !== 200) { notes.push('The search provider did not answer.'); continue }
    for (const r of (res.body as { results?: Hit[] } | null)?.results ?? []) { const k = r.url.replace(/#.*$/, '').replace(/\/$/, ''); const e = found.get(k); if (e) e.seen++; else found.set(k, { ...r, seen: 1 }) }
  }

  let sources: Source[] = []
  if (mode === 'wikipedia') {
    notes.push('Live web search isn’t set up on this site (it needs a search key on the server), so only Wikipedia was searched. Treat this as one source, not a comparison.')
    step('Searching Wikipedia'); event({ kind: 'search', query: `${q} (Wikipedia)` }); try { sources = await wikipedia(q, io, prefs) } catch { notes.push('Wikipedia could not be reached.') }
  } else {
    const ranked = rank([...found.values()], prefs, now).slice(0, 8)
    sources = ranked.map((h, i) => ({ n: i + 1, title: h.title, url: h.url, domain: domainOf(h.url), snippet: h.snippet, published: h.published, thumbnail: h.thumbnail, state: 'snippet' as const }))
    const read = sources.slice(0, DEPTH[prefs.depth].pages); let next = 0, got = 0; event({ kind: 'found', count: found.size })
    await Promise.all(Array.from({ length: Math.min(3, read.length) }, async () => {
      while (next < read.length) {
        const s = read[next++]; step(`Reading ${s.domain}`); event({ kind: 'read', domain: s.domain, read: got, of: read.length })
        try {
          const r = await io.json(`/api/page?url=${encodeURIComponent(s.url)}`); const b = r.body as { state?: string; reason?: string; text?: string; published?: string; title?: string; image?: string } | null
          if (r.status === 200 && b?.state === 'ok' && b.text) { got++; s.state = 'ok'; s.text = b.text; s.published ??= b.published; s.thumbnail ??= b.image }
          else { s.state = b?.state === 'blocked' ? 'blocked' : 'failed'; s.reason = b?.reason ?? 'The page could not be read.' }
        } catch { s.state = 'failed'; s.reason = 'The page could not be reached.' }
      }
    }))
    for (const s of read.filter((x) => x.state !== 'ok')) notes.push(`${s.domain}: ${s.reason} Only the search excerpt was used.`)
  }
  if (!sources.length && limited) throw new ResearchError(notes.join(' '), 'limit')
  if (!sources.length) throw new ResearchError(`I couldn’t find anything online about “${q}”.${notes.length ? ` ${notes.join(' ')}` : ''}`, 'empty')
  step('Comparing sources'); event({ kind: 'compare', count: sources.filter((s) => s.state === 'ok').length, tried: mode === 'live' ? Math.min(sources.length, DEPTH[prefs.depth].pages) : 0 })
  const { answer, conflicts } = buildAnswer(q, sources)
  if (sources.length && !answer.length) notes.push('None of the sources had a sentence that clearly answers this. Open the sources below.')
  const dates = sources.map((s) => time(s.published)).filter((x): x is number => x !== undefined)
  const r: Research = { id: newId(), query: q, at: now, mode, queries, sources, answer, conflicts, related: relatedFrom(q, sources), notes, newest: dates.length ? new Date(Math.max(...dates)).toISOString().slice(0, 10) : undefined }
  if (sources.length) cache.set(key, { at: now, r })
  return r
}
