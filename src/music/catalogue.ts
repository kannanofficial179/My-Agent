/**
 * The film-music catalogue: which films a composer scored (Wikidata, CC0) and what is on each soundtrack (Wikipedia,
 * CC BY-SA), read page by page. Metadata only — whether a song can be played is a separate question.
 */
import { MetadataError, norm, parseSoundtrack, wikiUrl, type Song } from './soundtrack'

export const LANGUAGE_IDS = { tamil: 'Q5885', hindi: 'Q1568', telugu: 'Q8097', malayalam: 'Q36236', english: 'Q1860' } as const
export type CatalogueLanguage = keyof typeof LANGUAGE_IDS

/** Composers collected automatically, in order. `page` is their English Wikipedia article. */
export const COMPOSERS = [
  { name: 'Harris Jayaraj', page: 'Harris_Jayaraj', title: 'Harris Jayaraj Collection' },
  { name: 'A.R. Rahman', page: 'A._R._Rahman', title: 'A. R. Rahman Hits' },
  { name: 'Anirudh', page: 'Anirudh_Ravichander', title: 'Anirudh Ravichander Hits' },
  { name: 'Yuvan Shankar Raja', page: 'Yuvan_Shankar_Raja', title: 'Yuvan Shankar Raja Hits' },
  { name: 'G.V. Prakash', page: 'G._V._Prakash_Kumar', title: 'G. V. Prakash Kumar Collection' },
  { name: 'Santhosh Narayanan', page: 'Santhosh_Narayanan', title: 'Santhosh Narayanan Collection' },
  { name: 'Vidyasagar', page: 'Vidyasagar_(composer)', title: 'Vidyasagar Classics' },
  { name: 'Ilaiyaraaja', page: 'Ilaiyaraaja', title: 'Ilaiyaraaja Classics' },
  { name: 'Deva', page: 'Deva_(composer)', title: 'Deva Hits' },
] as const

export interface FilmRef { page: string; year?: number }
export const PAGE_SIZE = 40

/** One page of a composer's films that have an article. An empty or short page is the end. */
export async function filmsBy(composerPage: string, language: CatalogueLanguage, offset: number, size = PAGE_SIZE): Promise<FilmRef[]> {
  const query = `SELECT ?title (MIN(YEAR(?d)) AS ?year) WHERE { <https://en.wikipedia.org/wiki/${composerPage}> schema:about ?c. ?film wdt:P86 ?c; wdt:P364 wd:${LANGUAGE_IDS[language]}. ?a schema:about ?film; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title. OPTIONAL { ?film wdt:P577 ?d } } GROUP BY ?title ORDER BY ?title LIMIT ${size} OFFSET ${offset}`
  let res: Response
  try { res = await fetch(`https://query.wikidata.org/sparql?${new URLSearchParams({ format: 'json', query })}`) } catch { throw new MetadataError('I couldn’t reach Wikidata.') }
  if (!res.ok) throw new MetadataError(res.status === 429 ? 'Wikidata asked me to slow down.' : `Wikidata answered with an error (${res.status}).`)
  const d = (await res.json()) as { results: { bindings: { title: { value: string }; year?: { value: string } }[] } }
  return d.results.bindings.map((b) => ({ page: b.title.value, year: Number(b.year?.value) || undefined }))
}

/** The wikitext of many articles, as few requests as the API allows (following its continuation). */
export async function wikitexts(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const moved = new Map<string, string>()                                    // asked-for title → the article it leads to
  for (let i = 0; i < titles.length; i += 20) {
    let cont: Record<string, string> = {}
    for (let guard = 0; guard < 20; guard++) {
      let res: Response
      try { res = await fetch(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1', titles: titles.slice(i, i + 20).join('|'), ...cont })}`) } catch { throw new MetadataError('I couldn’t reach Wikipedia. Check your internet connection and try again.') }
      if (!res.ok) throw new MetadataError(res.status === 429 ? 'Wikipedia asked me to slow down. Try again in a minute.' : `Wikipedia answered with an error (${res.status}).`)
      const d = (await res.json()) as { continue?: Record<string, string>; query?: { redirects?: { from: string; to: string }[]; pages?: { title: string; revisions?: { slots?: { main?: { content?: string } } }[] }[] } }
      for (const r of d.query?.redirects ?? []) moved.set(r.from, r.to)
      for (const p of d.query?.pages ?? []) { const text = p.revisions?.[0]?.slots?.main?.content; if (text) out.set(p.title, text) }
      if (!d.continue) break
      cont = d.continue
    }
  }
  for (const [from, to] of moved) { const text = out.get(to); if (text) out.set(from, text) }
  return out
}

export const filmLanguage = (wikitext: string) => (/\|\s*language\s*=([^\n]*)/i.exec(wikitext)?.[1] ?? '').toLowerCase()
export const filmName = (page: string) => page.replace(/\s*\([^)]*\)\s*$/, '')
/** The soundtrack article a film page itself points to. Never guessed from the title, which could be another film's. */
export const soundtrackLink = (wikitext: string) => /\{\{\s*(?:main|main article|further|see also)\s*\|\s*([^|}#\n]*\((?:[^()\n]*\s)?soundtrack\))/i.exec(wikitext)?.[1].trim()
/** The id of a collection about a film or person: the same on every device, so syncing can't duplicate it. */
export const collectionId = (kind: string, about: string) => `${kind}-${nameKey(about)}`
/** Spelling-tolerant key: "Varanaam Aayiram" and "Vaaranam Aayiram" are the same name, "Puli" and "Kutti Puli" are not. */
export const nameKey = (s: string) => norm(s).replace(/ /g, '').replace(/(\p{L})\1+/gu, '$1')

const NOT_A_SONG = /\b(theme|bgm|background score|instrumental|dialogue|trailer|teaser|karaoke)\b/i
const VERSION = /\s*[([][^)\]]*(reprise|remix|version|female|male|sad|unplugged|international)[^)\]]*[)\]]|\s+(reprise|remix)\b/gi
export const songKeyOf = (title: string) => nameKey(title.replace(VERSION, ''))

export interface CatalogueSong extends Song { movie: string; page: string; year?: number; composer: string; url: string }
/**
 * The songs on one film that are verifiably this composer's. On a film with several composers only the tracks credited to
 * them count; themes and score are left out; alternate versions are kept once.
 * `album` is the film's separate soundtrack article, used when the film page has no track list of its own.
 */
export function songsByComposer(wikitext: string, film: FilmRef, composer: RegExp, album?: { page: string; text: string }, language?: string): CatalogueSong[] {
  const own = parseSoundtrack(wikitext, language)
  const other = !own.songs.length && album ? parseSoundtrack(album.text, language) : undefined
  const parsed = other ? { composer: own.composer ?? other.composer, songs: other.songs } : own
  const url = wikiUrl(other?.songs.length ? album!.page : film.page)
  if (!parsed.songs.length) return []
  const shared = /,|&| and |<br|\n\*/.test(parsed.composer ?? '')
  const seen = new Set<string>()
  const out: CatalogueSong[] = []
  for (const s of parsed.songs) {
    if (NOT_A_SONG.test(s.title)) continue
    if (s.composer ? !composer.test(s.composer) : shared || (parsed.composer !== undefined && !composer.test(parsed.composer))) continue
    const key = songKeyOf(s.title)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...s, composer: s.composer ?? parsed.composer ?? '', movie: filmName(film.page), page: film.page, year: film.year, url })
  }
  return out
}
