/** PreferenceInferenceEngine. Pure arithmetic over stored observations, so every number shown can be recomputed and explained. */
import { adapterById } from './adapters'
import type { Method, Observation, Preference } from './types'

export const HALF_LIFE = 30, MIN_SEEN = 3
const DAY = 86_400_000
export const decay = (at: number, now: number, half = HALF_LIFE) => 0.5 ** (Math.max(0, now - at) / DAY / half)
/** Watching to the end is a signal, not proof of liking, so it is worth little more than staying. */
const WEIGHT: Record<Observation['signal'], number> = { completed: 1.2, engaged: 1, glanced: .25, skipped: -1 }
/** `agree` in -1..1; more recent, consistent evidence raises it, and it can never reach 1 by observation alone. */
export const confidence = (agree: number, weight: number) => Math.round(Math.min(.95, Math.abs(agree) * (weight / (weight + 5))) * 100) / 100
const id = (adapter: string, attribute: string) => `pref:${adapter}:${attribute}`
const pct = (n: number, of: number) => `${Math.round((n / of) * 100)}%`

export function infer(all: Observation[], now = Date.now()): Preference[] {
  const out: Preference[] = []
  const make = (adapter: Preference['adapter'], attribute: string, label: string, value: string, obs: Observation[], agree: number, evidence: string) => {
    const sessions = new Set(obs.map((o) => o.session)).size, w = obs.reduce((s, o) => s + decay(o.at, now), 0), days = new Set(obs.map((o) => Math.floor(o.at / DAY))).size
    out.push({ kind: 'preference', id: id(adapter, attribute), adapter, attribute, label, value, confidence: confidence(agree, w), count: obs.length, sessions, evidence, lastAt: Math.max(...obs.map((o) => o.at)), origin: 'inferred', term: sessions >= 3 && days >= 2 ? 'long-term' : 'temporary', halfLife: HALF_LIFE })
  }
  const by = <K>(xs: Observation[], key: (o: Observation) => K[]) => { const m = new Map<K, Observation[]>(); for (const o of xs) for (const k of key(o)) m.set(k, [...(m.get(k) ?? []), o]); return m }
  for (const [adapter, xs] of by(all, (o) => [o.adapter])) {
    for (const [topic, os] of by(xs, (o) => o.topics)) {
      if (os.length < MIN_SEEN) continue
      let s = 0, t = 0; for (const o of os) { const d = decay(o.at, now); s += WEIGHT[o.signal] * d; t += Math.abs(WEIGHT[o.signal]) * d }
      const agree = t ? s / t : 0; if (Math.abs(agree) < .25) continue
      const n = (k: Observation['signal']) => os.filter((o) => o.signal === k).length
      make(adapter, `topic:${topic}`, `Interest in ${topic}`, agree > 0 ? 'Often stays with it' : 'Often skips it', os, agree, `${os.length} seen: ${n('completed')} finished, ${n('engaged')} stayed with, ${n('glanced')} glanced at, ${n('skipped')} skipped.`)
    }
    if (xs.length >= 6) {
      const skipped = xs.filter((o) => o.signal === 'skipped').length, stay = xs.filter((o) => o.signal === 'engaged' || o.signal === 'completed').length, share = Math.max(skipped, stay) / xs.length
      if (share >= .5) make(adapter, 'pace', 'Browsing pace', skipped > stay ? 'Moves on quickly' : 'Takes time', xs, share, `${pct(skipped, xs.length)} of ${xs.length} pages were left within ${(adapterById(adapter)?.skip ?? 4000) / 1000} seconds; ${pct(stay, xs.length)} were stayed with.`)
    }
  }
  const lang = all.filter((o) => o.language && o.signal !== 'skipped')
  if (lang.length >= MIN_SEEN) { const g = [...by(lang, (o) => [o.language!])].sort((a, b) => b[1].length - a[1].length)[0], share = g[1].length / lang.length; if (share >= .6) make('navigation', 'language', 'Language of what you read', g[0], lang, share, `${g[1].length} of ${lang.length} pages you did not skip were in ${g[0]}.`) }
  const read = all.filter((o) => o.adapter === 'reading' && o.signal !== 'skipped')
  if (read.length >= 4) { const long = read.filter((o) => o.signal !== 'glanced').length, share = Math.max(long, read.length - long) / read.length; if (share >= .6) make('reading', 'depth', 'Level of detail', long * 2 >= read.length ? 'Detailed' : 'Short', read, share, `${long} of ${read.length} articles were read for more than 40 seconds.`) }
  const q = all.filter((o) => o.query)
  if (q.length >= MIN_SEEN) { const n = Math.round(q.reduce((s, o) => s + o.query!.split(/\s+/).length, 0) / q.length); make('research', 'search', 'Search style', n >= 4 ? 'Specific phrases' : 'A few key words', q, .7, `${q.length} searches with ${n} words on average.`) }
  const hours = by(all, (o) => [Math.floor(new Date(o.at).getHours() / 6)]), top = [...hours].sort((a, b) => b[1].length - a[1].length)[0]
  if (all.length >= 12 && top && top[1].length / all.length >= .6 && new Set(all.map((o) => Math.floor(o.at / DAY))).size >= 3) make('navigation', 'hours', 'When you usually browse', ['At night', 'In the morning', 'In the afternoon', 'In the evening'][top[0]], all, top[1].length / all.length, `${pct(top[1].length, all.length)} of ${all.length} observed pages.`)
  return out
}

/** The person's word outranks any count: what they confirmed, corrected or rejected stays as they left it. */
export function merge(fresh: Preference[], stored: Preference[]): Preference[] {
  const old = new Map(stored.map((p) => [p.id, p])), out: Preference[] = []
  for (const f of fresh) { const s = old.get(f.id); old.delete(f.id); out.push(!s || s.origin === 'inferred' ? f : { ...f, value: s.value, origin: s.origin, confidence: s.origin === 'rejected' ? 0 : 1, term: 'long-term', halfLife: null }) }
  for (const s of old.values()) if (s.origin !== 'inferred') out.push(s)
  return out.sort((a, b) => b.confidence - a.confidence)
}
/** Strong enough to act on. A rejected idea never is; a passing pattern is not either. */
export const usable = (p: Preference) => p.origin === 'confirmed' || p.origin === 'corrected' || (p.origin === 'inferred' && p.confidence >= .55 && p.term === 'long-term')

/** Finds a path of 2 to 6 pages on one site walked in the same order in at least three separate visits. */
export function findMethods(all: Observation[], known: Method[]): Method[] {
  const walks: Observation[][] = []; let cur: Observation[] = []
  for (const o of [...all].filter((x) => x.source === 'browser' && x.url).sort((a, b) => a.at - b.at)) { const p = cur.at(-1); if (p && p.session === o.session && p.site === o.site && o.at - p.at < 20 * 60_000) { if (p.url !== o.url) cur.push(o) } else { if (cur.length > 1) walks.push(cur); cur = [o] } }
  if (cur.length > 1) walks.push(cur)
  const count = new Map<string, { steps: Observation[]; walks: Set<number> }>()
  walks.forEach((w, i) => { for (let a = 0; a < w.length; a++) for (let n = 2; n <= 6 && a + n <= w.length; n++) { const part = w.slice(a, a + n), k = part.map((o) => o.url).join(' > '); const c = count.get(k) ?? { steps: part, walks: new Set<number>() }; c.walks.add(i); count.set(k, c) } })
  const good = [...count].filter(([, c]) => c.walks.size >= 3).sort((a, b) => b[1].steps.length - a[1].steps.length || b[1].walks.size - a[1].walks.size), out: Method[] = []
  for (const [k, c] of good) { if (out.some((m) => m.steps.map((s) => s.url).join(' > ').includes(k))) continue; const mid = `method:${k}`.slice(0, 400), was = known.find((m) => m.id === mid); out.push(was ? { ...was, seen: c.walks.size } : { kind: 'method', id: mid, site: c.steps[0].site, steps: c.steps.map((o) => ({ title: o.title, url: o.url! })), seen: c.walks.size, status: 'suggested', at: c.steps[0].at }) }
  return out.slice(0, 10)
}
