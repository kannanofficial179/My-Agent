/**
 * Which film it is, and what is publicly recorded about its copyright: from Wikidata, a free public database that needs no account.
 * It is the same record for every film, so nothing here knows about any one film or website. What isn't recorded stays unknown.
 */
import { LANGS, type FilmAsk } from './ask'

/** The network, replaceable in tests. */
export const filmIO = { fetch: (url: string, init?: RequestInit) => fetch(url, init) }
export interface Rights { /** free: public domain or openly licensed. */ kind: 'free' | 'protected' | 'unknown'; label?: string; /** Public domain only there. */ where?: string }
export interface Film {
  id?: string; title: string; about?: string; year?: number; languages: string[]; director?: string; cast: string[]; minutes?: number; names: string[]
  rights: Rights; official: string[]; /** Pages the record names as holding the film itself. */ pages: string[]; tmdb?: string
}
type Snak = { datavalue?: { value: unknown } }
interface Claim { mainsnak: Snak; rank?: string; qualifiers?: Record<string, Snak[]> }
interface Entity { id: string; labels?: Record<string, { value: string }>; descriptions?: Record<string, { value: string }>; aliases?: Record<string, { value: string }[]>; claims?: Record<string, Claim[]> }
const API = 'https://www.wikidata.org/w/api.php', PUBLIC_DOMAIN = 'Q19652', COPYRIGHTED = 'Q50423863', TRAILER = 'Q622550'
async function ask(p: Record<string, string>, signal: AbortSignal): Promise<Record<string, unknown>> {
  const r = await filmIO.fetch(`${API}?${new URLSearchParams({ ...p, format: 'json', origin: '*' })}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) }); if (!r.ok) throw new Error('The film database did not answer.'); const j = await r.json() as Record<string, unknown>; if (j.error) throw new Error('The film database did not answer.'); return j
}
export const key = (s: string) => s.normalize('NFKD').replace(/\p{Mn}+/gu, (m) => (/[\u0300-\u036f]/.test(m) ? '' : m)).toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
const idOf = (s?: Snak) => (s?.datavalue?.value as { id?: string } | undefined)?.id, ids = (e: Entity, p: string) => (e.claims?.[p] ?? []).filter((c) => c.rank !== 'deprecated').map((c) => idOf(c.mainsnak)).filter((x): x is string => !!x)
const words = (e: Entity, p: string) => (e.claims?.[p] ?? []).filter((c) => c.rank !== 'deprecated' && !(c.qualifiers?.P3831 ?? []).some((q) => idOf(q) === TRAILER)).map((c) => c.mainsnak.datavalue?.value).filter((x): x is string => typeof x === 'string')
const nameOf = (e?: Entity) => e?.labels?.en?.value ?? e?.labels?.mul?.value ?? Object.values(e?.labels ?? {})[0]?.value ?? ''
const yearOf = (e: Entity) => { const l = (e.claims?.P577 ?? []).map((c) => Number(/^\+?(\d{4})/.exec((c.mainsnak.datavalue?.value as { time?: string } | undefined)?.time ?? '')?.[1])).filter(Boolean); return l.length ? Math.min(...l) : undefined }
const PER: Record<string, number> = { Q7727: 1, Q11574: 1 / 60, Q25235: 60 }
const minutesOf = (e: Entity) => { const v = e.claims?.P2047?.[0]?.mainsnak.datavalue?.value as { amount?: string; unit?: string } | undefined, k = PER[v?.unit?.split('/').pop() ?? '']; return v?.amount && k ? Math.round(Number(v.amount) * k * 10) / 10 : undefined }
const IS_FILM = /\b(?:film|movie|short|serial|(?:tele|web|television|tv) ?series|miniseries|documentary|animation|anime)\b/i, NOT_FILM = /\b(?:soundtrack|album|song|poster|character|festival|franchise|studio|company|video game|scene|award|book|novel|actor|director$)\b/i

/** The database hands out fifty at a time. */
async function entities(list: string[], props: string, signal: AbortSignal): Promise<Record<string, Entity>> { const l = [...new Set(list)].slice(0, 150), out: Record<string, Entity> = {}; for (let i = 0; i < l.length; i += 50) Object.assign(out, (await ask({ action: 'wbgetentities', ids: l.slice(i, i + 50).join('|'), props, languages: 'en|mul|ta|hi|te|ml|kn' }, signal)).entities); return out }

async function filled(l: Entity[], signal: AbortSignal): Promise<Film[]> {
  const about = await entities(l.flatMap((e) => [...ids(e, 'P364'), ...ids(e, 'P57').slice(0, 2), ...ids(e, 'P161').slice(0, 3), ...ids(e, 'P275'), ...(e.claims?.P6216 ?? []).flatMap((c) => (c.qualifiers?.P1001 ?? []).map(idOf).filter((x): x is string => !!x))]), 'labels', signal), n = (id?: string) => nameOf(about[id ?? ''])
  return l.map((e) => {
    const open = ids(e, 'P275').map(n).find((x) => /creative commons|\bcc[ -]|public domain|cc0/i.test(x)), status = (e.claims?.P6216 ?? []).filter((c) => c.rank !== 'deprecated'), pd = status.find((c) => idOf(c.mainsnak) === PUBLIC_DOMAIN)
    const where = pd ? [...new Set((pd.qualifiers?.P1001 ?? []).map((q) => n(idOf(q))).filter(Boolean))].slice(0, 2).join(' and ') : ''
    const rights: Rights = open ? { kind: 'free', label: open } : pd ? { kind: 'free', label: 'public domain', ...(where ? { where } : {}) } : status.some((c) => idOf(c.mainsnak) === COPYRIGHTED) ? { kind: 'protected' } : { kind: 'unknown' }
    return {
      id: e.id, title: nameOf(e), about: e.descriptions?.en?.value, year: yearOf(e), languages: ids(e, 'P364').map(n).filter(Boolean), director: ids(e, 'P57').slice(0, 2).map(n).filter(Boolean).join(' and ') || undefined, cast: ids(e, 'P161').slice(0, 3).map(n).filter(Boolean), minutes: minutesOf(e),
      names: [...new Set([...Object.values(e.labels ?? {}).map((x) => x.value), ...Object.values(e.aliases ?? {}).flat().map((x) => x.value)])].slice(0, 40), rights, official: words(e, 'P856').filter((u) => /^https?:/.test(u)).slice(0, 3), tmdb: words(e, 'P4947')[0],
      pages: [...words(e, 'P10').map((f) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(f.replace(/ /g, '_'))}`), ...words(e, 'P724').map((i) => `https://archive.org/details/${encodeURIComponent(i)}`)].slice(0, 6),
    }
  })
}

/** The films that fit, best first. More than one means the request does not say which. Empty: none is recorded. */
export async function identify(a: FilmAsk, signal: AbortSignal): Promise<Film[]> {
  if (a.id) return single(await filled(Object.values(await entities([a.id], 'labels|descriptions|aliases|claims', signal)), signal))
  const find = async (search: string, language: string) => ((await ask({ action: 'wbsearchentities', search, language, uselang: 'en', type: 'item', limit: '12' }, signal)).search as { id: string }[] | undefined ?? []).map((x) => x.id), lang = /[\u0b80-\u0bff]/.test(a.title) ? 'ta' : /[\u0900-\u097f]/.test(a.title) ? 'hi' : 'en'
  // by name alone a short title drowns in villages and plants ("Puli"), so things that have a director are asked for as well
  const directed = async (more: string) => (((await ask({ action: 'query', list: 'search', srsearch: `inlabel:"${a.title.replace(/["\\]/g, ' ')}" haswbstatement:P57${more}`, srlimit: '100', srprop: '' }, signal)).query as { search?: { title: string }[] } | undefined)?.search ?? []).map((x) => x.title)
  const asked = await Promise.allSettled([find(a.title, lang), directed(a.language ? ` haswbstatement:P364=${LANGS[a.language]}` : '')]), l = await fitting(a, asked.flatMap((x) => (x.status === 'fulfilled' ? x.value : [])), signal); if (l.length) return l
  if (asked.some((x) => x.status === 'rejected')) throw new Error('The film database did not answer.')        // half an answer is not "there is none"
  return fitting(a, [...await find(`${a.title} film`, lang), ...(a.language ? await directed('') : [])], signal)
}
async function fitting(a: FilmAsk, list: string[], signal: AbortSignal): Promise<Film[]> {
  const got = Object.values(await entities(list, 'labels|descriptions|aliases|claims', signal)), want = key(a.title)
  const films = got.filter((e) => { const d = e.descriptions?.en?.value ?? ''; return (IS_FILM.test(d) || !!e.claims?.P57 && !!e.claims?.P577) && !NOT_FILM.test(d) })
  const named = (e: Entity) => [...Object.values(e.labels ?? {}), ...Object.values(e.aliases ?? {}).flat()].some((x) => key(x.value) === want)
  let l = films.filter(named)
  if (a.year) l = l.filter((e) => { const y = yearOf(e); return y !== undefined && Math.abs(y - a.year!) <= 1 })
  if (a.language) { const q = LANGS[a.language], own = l.filter((e) => ids(e, 'P364').includes(q)); l = own.length ? own : l.filter((e) => !e.claims?.P364) }
  return single(await filled(l.sort((x, y) => (yearOf(y) ?? 0) - (yearOf(x) ?? 0)).slice(0, 6), signal))        // the newest is meant most often
}
/** A version of the same film (same year, same director) is no second film: the entry that knows more stands for both. */
export function single(l: Film[]): Film[] {
  const by = (f: Film) => (f.director ?? '').split(' and '), more = (f: Film) => f.pages.length + f.official.length + f.languages.length + f.cast.length + (f.minutes ? 1 : 0) + (f.tmdb ? 1 : 0)
  return l.filter((f, i) => !l.some((g, j) => i !== j && f.year === g.year && !!f.director && by(f).some((d) => by(g).includes(d)) && (more(g) > more(f) || more(g) === more(f) && j < i)))
}

/** Films that are recorded as free to keep, and where the film itself is. Every row comes from the database's answer. */
export async function freeFilms(language: string | undefined, signal: AbortSignal): Promise<{ id: string; title: string; year?: number; rights: string }[]> {
  const q = `SELECT ?f ?fLabel (MIN(YEAR(?d)) AS ?y) (SAMPLE(?lLabel) AS ?r) WHERE { ${language ? `?f wdt:P364 wd:${LANGS[language]}.` : ''} ?f wdt:P31/wdt:P279? wd:Q11424. { ?f wdt:P6216 wd:${PUBLIC_DOMAIN} } UNION { ?f wdt:P275 ?l. ?l rdfs:label ?lLabel. FILTER(LANG(?lLabel)="en" && CONTAINS(LCASE(?lLabel),"creative commons")) } { ?f wdt:P724 ?w } UNION { ?f wdt:P10 ?w } OPTIONAL { ?f wdt:P577 ?d } SERVICE wikibase:label { bd:serviceParam wikibase:language "en,ta,hi". } } GROUP BY ?f ?fLabel LIMIT 25`
  const r = await filmIO.fetch(`https://query.wikidata.org/sparql?${new URLSearchParams({ query: q, format: 'json' })}`, { headers: { accept: 'application/sparql-results+json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(40_000)]) }); if (!r.ok) throw new Error('The film database did not answer.')
  type Cell = { value: string } | undefined; const d = await r.json() as { results: { bindings: Record<string, Cell>[] } }
  return d.results.bindings.map((b) => ({ id: b.f!.value.split('/').pop()!, title: b.fLabel?.value ?? '', year: Number(b.y?.value) || undefined, rights: b.r?.value ?? 'public domain' })).filter((x) => x.title && !/^Q\d+$/.test(x.title))
}
export const nameFilm = (f: Pick<Film, 'title' | 'year' | 'languages' | 'director'>) => `“${f.title}”${[f.year, f.languages.slice(0, 2).join(' and '), f.director && `by ${f.director}`].filter(Boolean).length ? ` (${[f.year, f.languages.slice(0, 2).join(' and '), f.director && `by ${f.director}`].filter(Boolean).join(', ')})` : ''}`
