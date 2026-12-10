/**
 * MusicEntityResolver: which person or film a name means, and what Wikidata and Wikipedia say about them. A person is
 * identified by the link in the film's own article when there is one; otherwise only someone whose name matches exactly
 * AND whose recorded occupation fits the role. Anything less certain is offered back as a choice. Profiles are keyed by
 * Wikidata id, so "Anirudh", "அனிருத்" and "Anirudh Ravichander" are one profile.
 */
import { commonsPoster, filmArt } from '../artwork'
import { LANGUAGE_IDS, filmName, nameKey, wikitexts } from '../catalogue'
import { freeImage, wikiUrl, type Art } from '../soundtrack'
import type { Role } from './metadata'
import { ensureFetch, mayFetch, recall, remember, sparql, summary, wikidataApi, wikipediaApi } from './sources'

type Value = string | { id?: string; time?: string }
interface Raw {
  id: string
  labels?: Record<string, { value: string }>
  aliases?: Record<string, { value: string }[]>
  descriptions?: Record<string, { value: string }>
  claims?: Record<string, { rank?: string; mainsnak?: { datavalue?: { value: Value } } }[]>
  sitelinks?: { enwiki?: { title: string } }
}

const values = (e: Raw, p: string): Value[] => (e.claims?.[p] ?? []).filter((c) => c.rank !== 'deprecated').map((c) => c.mainsnak?.datavalue?.value).filter((v): v is Value => v !== undefined)
const ids = (e: Raw, p: string) => values(e, p).map((v) => (typeof v === 'object' ? v.id : undefined)).filter((v): v is string => !!v)
const label = (e: Raw) => e.labels?.en?.value ?? e.labels?.ta?.value ?? e.id
const namesOf = (e: Raw) => [...new Set([...Object.values(e.labels ?? {}).map((l) => l.value), ...Object.values(e.aliases ?? {}).flat().map((a) => a.value)])]

async function entities(list: string[], props = 'labels|aliases|descriptions|claims|sitelinks'): Promise<Raw[]> {
  const out: Raw[] = []
  for (let i = 0; i < list.length; i += 50) {
    const r = await wikidataApi<{ entities?: Record<string, Raw> }>({ action: 'wbgetentities', ids: list.slice(i, i + 50).join('|'), props, languages: 'en|ta', sitefilter: 'enwiki' })
    out.push(...Object.values(r.entities ?? {}))
  }
  return out
}
/** The Wikidata id behind an English Wikipedia article, following renames. */
async function itemOf(page: string): Promise<string | undefined> {
  const r = await wikipediaApi<{ query?: { pages?: { pageprops?: { wikibase_item?: string; disambiguation?: string } }[] } }>({ action: 'query', titles: page, redirects: '1', prop: 'pageprops', ppprop: 'wikibase_item|disambiguation' })
  const props = r.query?.pages?.[0]?.pageprops
  return props && props.disambiguation === undefined ? props.wikibase_item : undefined
}

// ------------------------------------------------------------- people
const JOBS: Record<Role, RegExp> = {
  singer: /singer|vocalist|rapper/i,
  composer: /composer|music director|music producer|film score/i,
  lyricist: /lyricist|songwriter|poet|writer/i,
  director: /director/i,
  producer: /producer/i,
  cast: /actor|actress/i,
}
const HUMAN = 'Q5'
const INDIA = 'Q668'
const GROUPS = new Set(['Q215380', 'Q2088357', 'Q5741069', 'Q9212979', 'Q641066'])   // band, ensemble, rock band, duo, girl group
const isPerson = (e: Raw) => ids(e, 'P31').some((t) => t === HUMAN || GROUPS.has(t))

export interface Candidate { id: string; name: string; description?: string }
export type Resolved = { status: 'found'; id: string } | { status: 'ambiguous'; options: Candidate[] } | { status: 'notFound' }

/** The article a film page links this name to, if it links it to exactly one. */
export function linkFor(text: string, name: string): string | undefined {
  const want = nameKey(name)
  const found = new Set<string>()
  for (const m of text.matchAll(/\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g)) {
    const target = m[1].trim()
    if (/^(file|category|image):/i.test(target)) continue
    if (nameKey(m[2] || filmName(target)) === want || nameKey(filmName(target)) === want) found.add(target[0].toUpperCase() + target.slice(1))
  }
  return found.size === 1 ? [...found][0] : undefined
}

async function occupations(list: Raw[]): Promise<Map<string, string>> {
  const all = [...new Set(list.flatMap((e) => ids(e, 'P106')))]
  return new Map((await entities(all, 'labels')).map((e) => [e.id, label(e)]))
}

export async function resolvePerson(name: string, role: Role, context: { page?: string } = {}): Promise<Resolved> {
  const cacheId = `who:${role}:${nameKey(name)}:${context.page ?? ''}`
  const saved = recall<string>(cacheId) ?? recall<string>(cacheId, !mayFetch())
  if (saved) return { status: 'found', id: saved }
  const found = (id: string): Resolved => { remember(cacheId, id); return { status: 'found', id } }
  ensureFetch()

  // the film's own article names which person it means
  if (context.page) {
    const text = (await wikitexts([context.page])).get(context.page) ?? ''
    const link = linkFor(text, name)
    const id = link ? await itemOf(link) : undefined
    if (id) { const [e] = await entities([id]); if (e && isPerson(e)) return found(id) }
  }

  const language = /[஀-௿]/.test(name) ? 'ta' : 'en'
  const search = await wikidataApi<{ search?: { id: string }[] }>({ action: 'wbsearchentities', search: name, language, uselang: 'en', type: 'item', limit: '10' })
  const hits = (search.search ?? []).map((s) => s.id)
  if (!hits.length) return { status: 'notFound' }
  const raw = (await entities(hits)).filter(isPerson).sort((a, b) => hits.indexOf(a.id) - hits.indexOf(b.id))
  const jobs = await occupations(raw)
  // the occupation list is often incomplete (a playback singer listed only as "songwriter"), so the record's description counts too
  const fits = raw.filter((e) => ids(e, 'P106').some((j) => JOBS[role].test(jobs.get(j) ?? '')) || JOBS[role].test(e.descriptions?.en?.value ?? ''))
  const key = nameKey(name)
  const exact = fits.filter((e) => namesOf(e).some((n) => nameKey(n) === key))
  const indian = (e: Raw) => ids(e, 'P27').includes(INDIA) || /indian|tamil/i.test(e.descriptions?.en?.value ?? '')
  const local = exact.filter(indian)
  if (local.length === 1) return found(local[0].id)
  const pool = local.length ? local : exact.length ? exact : fits
  if (!pool.length) return { status: 'notFound' }
  // one namesake from elsewhere, or only near-matches: ask rather than assume
  return { status: 'ambiguous', options: pool.slice(0, 5).map((e) => ({ id: e.id, name: label(e), description: e.descriptions?.en?.value })) }
}
/** Remembers which one you picked for this name. */
export const choosePerson = (name: string, role: Role, page: string | undefined, id: string) => { remember(`who:${role}:${nameKey(name)}:${page ?? ''}`, id) }

export interface Work { title: string; page?: string; year?: number }
export interface PersonProfile {
  id: string; name: string; tamil?: string; names: string[]; roles: string[]; description?: string
  bio?: string; page?: string; languages: string[]; works: Work[]; image?: Art
  /** What couldn't be read this time. */ problems: string[]
}

/** The property by which a film records someone in this role. Singers aren't recorded on films. */
const ON_FILM: Partial<Record<Role, string>> = { composer: 'P86', director: 'P57', producer: 'P162', cast: 'P161', lyricist: 'P676' }

async function filmsOf(id: string, role: Role): Promise<Work[]> {
  const prop = ON_FILM[role]
  if (!prop || !/^Q\d+$/.test(id)) return []
  // the best-documented works first, as a stand-in for "notable"
  const r = await sparql<{ results?: { bindings: { title: { value: string }; year?: { value: string } }[] } }>(
    `SELECT ?title (MIN(YEAR(?d)) AS ?year) (SAMPLE(?n) AS ?links) WHERE { ?film wdt:${prop} wd:${id}; wikibase:sitelinks ?n. ?a schema:about ?film; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title. OPTIONAL { ?film wdt:P577 ?d } } GROUP BY ?title ORDER BY DESC(?links) LIMIT 12`)
  return (r.results?.bindings ?? []).map((b) => ({ title: filmName(b.title.value), page: b.title.value, year: Number(b.year?.value) || undefined }))
}

/** Runs one part of a profile: failing costs that part only. */
async function part<T>(problems: string[], run: () => Promise<T>, fallback: T): Promise<T> {
  try { return await run() } catch (e) { const m = e instanceof Error ? e.message : 'Something didn’t load.'; if (!problems.includes(m)) problems.push(m); return fallback }
}

export async function personProfile(id: string, role: Role): Promise<PersonProfile> {
  const cacheId = `person:${id}:${role}`
  const saved = recall<PersonProfile>(cacheId) ?? (mayFetch() ? undefined : recall<PersonProfile>(cacheId, true))
  if (saved) return saved
  ensureFetch()
  const [e] = await entities([id])
  if (!e) throw new Error('That profile is no longer on Wikidata.')
  const problems: string[] = []
  const page = e.sitelinks?.enwiki?.title
  const refs = [...ids(e, 'P106'), ...ids(e, 'P1412')]
  const names = await part(problems, async () => new Map((await entities(refs, 'labels')).map((x) => [x.id, label(x)])), new Map<string, string>())
  const pick = (p: string) => ids(e, p).map((x) => names.get(x)).filter((x): x is string => !!x)
  const file = values(e, 'P18').find((v): v is string => typeof v === 'string')
  const [bio, works, image] = await Promise.all([
    page ? part(problems, () => summary(page), undefined) : Promise.resolve(undefined),
    part(problems, () => filmsOf(id, role), [] as Work[]),
    // Wikidata's own picture of this item, else the article's free one; never a picture found by name
    part(problems, async () => (file ? await commonsPoster(file, 100) : null) ?? (page ? await freeImage(page) : null), null),
  ])
  const profile: PersonProfile = {
    id, name: label(e), tamil: e.labels?.ta?.value, names: namesOf(e), roles: pick('P106').slice(0, 5), description: e.descriptions?.en?.value,
    bio, page, languages: pick('P1412'), works, image: image ?? undefined, problems,
  }
  return problems.length ? profile : remember(cacheId, profile)
}

// -------------------------------------------------------------- films
export interface Ref { id: string; name: string }
export interface FilmProfile {
  id?: string; title: string; page: string; tamil?: string; year?: number; languages: string[]
  directors: Ref[]; cast: Ref[]; composers: Ref[]; producers: Ref[]; companies: string[]
  about?: string; poster?: Art; problems: string[]
}

export async function filmProfile(film: { page: string; title?: string; year?: number }): Promise<FilmProfile> {
  const cacheId = `film:${film.page}`
  const saved = recall<FilmProfile>(cacheId) ?? (mayFetch() ? undefined : recall<FilmProfile>(cacheId, true))
  if (saved) return saved
  ensureFetch()
  const problems: string[] = []
  const title = film.title ?? filmName(film.page)
  const e = await part(problems, async () => { const id = await itemOf(film.page); return id ? (await entities([id]))[0] : undefined }, undefined as Raw | undefined)
  const refs = e ? [...ids(e, 'P57'), ...ids(e, 'P161').slice(0, 12), ...ids(e, 'P86'), ...ids(e, 'P162'), ...ids(e, 'P272'), ...ids(e, 'P364')] : []
  const names = await part(problems, async () => new Map((await entities([...new Set(refs)], 'labels')).map((x) => [x.id, label(x)])), new Map<string, string>())
  const people = (p: string, n = 8): Ref[] => (e ? ids(e, p).slice(0, n).flatMap((id) => (names.get(id) ? [{ id, name: names.get(id)! }] : [])) : [])
  const dated = e ? values(e, 'P577').map((v) => Number(typeof v === 'object' ? /^\+(\d{4})/.exec(v.time ?? '')?.[1] : 0)).filter(Boolean) : []
  const year = dated.length ? Math.min(...dated) : film.year
  const languages = people('P364').map((x) => x.name)
  const language = (Object.keys(LANGUAGE_IDS) as (keyof typeof LANGUAGE_IDS)[]).find((l) => e && ids(e, 'P364').includes(LANGUAGE_IDS[l]))
  const [about, poster] = await Promise.all([
    part(problems, () => summary(film.page), undefined),
    part(problems, () => filmArt({ page: film.page, title, year, language }), null),
  ])
  const profile: FilmProfile = {
    id: e?.id, title, page: film.page, tamil: e?.labels?.ta?.value, year, languages,
    directors: people('P57'), cast: people('P161', 12), composers: people('P86'), producers: people('P162'), companies: people('P272').map((x) => x.name),
    about, poster: poster ?? undefined, problems,
  }
  return problems.length ? profile : remember(cacheId, profile)
}

export const sourceUrl = (page?: string, id?: string) => (page ? wikiUrl(page) : id ? `https://www.wikidata.org/wiki/${id}` : undefined)
