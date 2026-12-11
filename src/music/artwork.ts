/**
 * PlaylistArtworkService: covers for film and artist collections. A film gets its poster — a freely licensed one on
 * Wikimedia Commons, else TMDB's through the app's own server function — and never a song's thumbnail. The film is identified through its
 * Wikipedia article's Wikidata record, which carries TMDB's id, so a namesake from another year can't be picked.
 * Posters on Wikipedia itself are "fair use" and are not taken. Nothing is downloaded: only the picture's address is kept.
 */
import type { Playlist } from '@/db/types'
import { useApp } from '@/store/app'
import { nameKey } from './catalogue'
import { coverOf } from './cover'
import * as lib from './library'
import { resilientFetch } from '@/lib/resilient'
import { freeImage } from './soundtrack'

type Art = NonNullable<Playlist['art']>
export { coverOf }
const TMDB = '/api/tmdb'
/** Whether this deployment has a TMDB key. Asked once; unknown (null) after a network failure, so it is asked again. */
let posters: boolean | null = null
async function checkPosters() {
  if (posters !== null) return
  try { const res = await fetch(TMDB); posters = res.ok && !!((await res.json().catch(() => ({}))) as { configured?: boolean }).configured } catch { /* offline */ }
}
/** Test helper: forget the answer. */
export const forgetPosterService = () => { posters = null; records.clear() }

const RETRY = 3 * 86400_000
/** Bumped when looking gets better, so films missed before are looked for again. */
const LOOK = 'tmdb2'
/** TMDB allows its data to be kept for up to six months. */
const REVERIFY = 180 * 86400_000

function due(p: Playlist) {
  const art = coverOf(p)
  if (art) return art.provider === 'tmdb' && Date.now() - (art.checkedAt ?? 0) > REVERIFY
  // posters becoming available since the last look is a reason to look again
  return Date.now() - (p.artAt ?? 0) > RETRY || (p.kind === 'movie' && !!posters && p.artWith !== LOOK)
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await resilientFetch(url, init, { tries: 2 })
  if (!res.ok) throw Object.assign(new Error(res.status === 401 ? 'TMDB refused the key.' : `The picture service answered ${res.status}.`), { status: res.status })
  return (await res.json()) as T
}

interface Claims { [p: string]: { mainsnak?: { datavalue?: { value?: unknown } } }[] | undefined }
const claim = (c: Claims, p: string) => c[p]?.[0]?.mainsnak?.datavalue?.value as string | undefined
const records = new Map<string, Claims>()
async function entities(pages: string[]) {
  const r = await json<{ entities?: Record<string, { claims?: Claims; sitelinks?: { enwiki?: { title: string } } }> }>(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetentities', format: 'json', origin: '*', sites: 'enwiki', titles: pages.join('|'), props: 'claims|sitelinks', sitefilter: 'enwiki' })}`)
  for (const e of Object.values(r.entities ?? {})) { const title = e.sitelinks?.enwiki?.title ?? (pages.length === 1 ? pages[0] : undefined); if (title && e.claims) records.set(title, e.claims) }
}
/** One request for up to 50 films, so a big library isn't turned away for asking too often. */
async function prefetch(pages: string[]) {
  for (let i = 0; i < pages.length; i += 50) await entities(pages.slice(i, i + 50)).catch(() => { /* asked one by one below */ })
}
async function wikidata(page: string): Promise<Claims> {
  if (!records.has(page)) await entities([page])
  if (records.has(page)) return records.get(page)!
  // the article was renamed: follow it to its current name
  const r = await json<{ query?: { redirects?: { to: string }[] } }>(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', titles: page, redirects: '1' })}`)
  const to = r.query?.redirects?.at(-1)?.to
  if (to) { await entities([to]); records.set(page, records.get(to) ?? {}) }
  return records.get(page) ?? {}
}

/** A picture Commons itself says is free to use. */
export async function commonsPoster(file: string, minWidth = 300): Promise<Art | null> {
  const r = await json<{ query?: { pages?: { imageinfo?: { thumburl?: string; descriptionurl?: string; width?: number; extmetadata?: Record<string, { value?: string }> }[] }[] } }>(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', titles: `File:${file}`, prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiurlwidth: '600' })}`)
  const i = r.query?.pages?.[0]?.imageinfo?.[0]
  const m = i?.extmetadata
  const license = m?.LicenseShortName?.value
  if (!i?.thumburl || !license || m?.NonFree?.value || /fair use|non-?free/i.test(license) || (i.width ?? 0) < minWidth) return null
  return { url: i.thumburl, source: i.descriptionurl ?? 'https://commons.wikimedia.org', license, credit: (m?.Artist?.value ?? '').replace(/<[^>]+>/g, '').trim().slice(0, 80) || undefined, provider: 'commons' }
}

interface Movie { id: number; title?: string; original_title?: string; original_language?: string; release_date?: string; poster_path?: string | null }
const LANG: Record<string, string> = { tamil: 'ta', hindi: 'hi', telugu: 'te', malayalam: 'ml', english: 'en' }
const tmdb = <T>(params: Record<string, string>) => json<T>(`${TMDB}?${new URLSearchParams(params)}`)
async function tmdbPoster(p: Playlist, id: string | undefined): Promise<Art | null> {
  let movie: Movie | undefined
  if (id) movie = await tmdb<Movie>({ id }).catch((e: { status?: number }) => { if (e.status === 404) return undefined; throw e })
  if (!movie?.poster_path && p.entity) {
    // no usable id on record: only a single film with this exact name and language (and year, when known) will do
    const year = Number(/\b(19|20)\d\d\b/.exec(`${p.description ?? ''} ${p.wiki ?? ''}`)?.[0])
    const language = LANG[p.language ?? useApp.getState().settings.musicLanguage ?? 'tamil']
    const r = await tmdb<{ results?: Movie[] }>({ query: p.entity })
    const fits = (r.results ?? []).filter((m) => m.poster_path && [m.title, m.original_title].some((t) => t && nameKey(t) === nameKey(p.entity!)) && m.original_language === language && (!year || Math.abs(Number(m.release_date?.slice(0, 4)) - year) <= 1))
    if (fits.length === 1) movie = fits[0]
  }
  if (!movie?.poster_path) return null
  return { url: `https://image.tmdb.org/t/p/w500${movie.poster_path}`, source: `https://www.themoviedb.org/movie/${movie.id}`, license: 'TMDB', credit: 'TMDB', provider: 'tmdb' }
}

async function find(p: Playlist): Promise<Art | null> {
  if (p.kind === 'movie') {
    const claims: Claims = p.wiki ? await wikidata(p.wiki) : {}
    const file = claim(claims, 'P3383')                                          // "film poster" on Commons
    const free = file ? await commonsPoster(file) : null
    return free ?? (posters ? tmdbPoster(p, claim(claims, 'P4947')) : null)
  }
  const art = p.entity ? await freeImage(p.wiki ?? p.entity) : null              // the person's free portrait
  return art ? { ...art, provider: 'commons' } : null
}

/** The poster for a film that may have no playlist, from the same sources and under the same settings. */
export async function filmArt(film: { page: string; title: string; year?: number; language?: string }): Promise<Art | null> {
  if (!allowed()) return null
  await checkPosters()
  return find({ kind: 'movie', wiki: film.page, entity: film.title, language: film.language, description: film.year ? String(film.year) : undefined } as Playlist)
}

const allowed = () => { const s = useApp.getState().settings; return !!s.agentAutoFetch && s.musicArtwork !== false }

/**
 * Looks once and remembers. Failing is fine: the titled cover stays and it is tried again later. Songs, order,
 * favourites and the playlist's edit time are not touched.
 */
export async function withArtwork(p: Playlist): Promise<Playlist> {
  if (!p.kind || !allowed()) return p
  await checkPosters()
  if (!due(p)) return p
  let art: Art | null
  try { art = await find(p) } catch { return p }                                 // offline or refused: not counted as looked
  const now = (await lib.getPlaylist(p.id)) ?? p
  const out: Playlist = { ...now, artAt: Date.now(), artWith: posters ? LOOK : 'free' }
  if (art) out.art = { ...art, ...(now.art?.url === art.url && now.art.focal ? { focal: now.art.focal } : {}), about: now.wiki ?? now.entity, checkedAt: Date.now() }
  else if (!coverOf(now)) delete out.art                                         // drops an old song thumbnail
  await lib.putPlaylist(out)
  return out
}

let job: Promise<number> | null = null
/** Corrects the covers of every film and artist playlist, one at a time in the background. Returns how many it found. */
export function refreshArtwork(o: { delay?: number } = {}): Promise<number> {
  return (job ??= (async () => {
    let found = 0
    if (!allowed()) return found
    await checkPosters()
    // anything the services turn away is tried again after a pause, instead of waiting for the next visit
    for (let pass = 0; pass < 3; pass++) {
      const todo = (await lib.listPlaylists()).filter((x) => x.kind && due(x))
      if (!todo.length) break
      if (pass) await new Promise((r) => setTimeout(r, (o.delay ?? 400) * 20))
      await prefetch(todo.filter((p) => p.kind === 'movie' && p.wiki).map((p) => p.wiki!))
      let failed = 0
      for (const p of todo) {
        const next = await withArtwork(p)
        if (next === p) { failed++; continue }
        if (coverOf(next)) found++
        await new Promise((r) => setTimeout(r, o.delay ?? 400))                   // be gentle with the free services
      }
      if (!failed) break
    }
    return found
  })().finally(() => { job = null }))
}
