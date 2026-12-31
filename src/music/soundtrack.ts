/**
 * What is on a film's soundtrack, from Wikipedia's official API (no key; text is CC BY-SA). It says which songs exist,
 * never whether they can be played here — that is decided separately.
 */
import { distance } from '@/agent/nlp/fuzzy'
import { useApp } from '@/store/app'
import { filmLanguage, filmName, nameKey, soundtrackLink, wikitexts } from './catalogue'

export interface Film { page: string; title: string; year?: number; description: string; language?: string }
export interface Song { title: string; singers?: string; lyricist?: string; composer?: string; durationMs?: number }
export interface Soundtrack { composer?: string; songs: Song[]; url: string }
export interface Art { url: string; source: string; license?: string; credit?: string }
export class MetadataError extends Error {}

const WIKI = 'https://en.wikipedia.org/w/api.php'
export const wikiUrl = (page: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(page.replace(/ /g, '_'))}`
export const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()

async function api<T>(params: Record<string, string>): Promise<T> {
  let res: Response
  try { res = await fetch(`${WIKI}?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params })}`) } catch { throw new MetadataError('I couldn’t reach Wikipedia. Check your internet connection and try again.') }
  if (!res.ok) throw new MetadataError(res.status === 429 ? 'Wikipedia asked me to slow down. Try again in a minute.' : `Wikipedia answered with an error (${res.status}).`)
  return (await res.json()) as T
}

/** Films whose own name is exactly this. Several answers means the caller must ask which one. */
export async function findFilms(name: string, o: { /** With no exact name, accept one a letter or two away ("Alai Payuthe"). */ near?: boolean } = {}): Promise<Film[]> {
  const year = /\b(19|20)\d\d\b/.exec(name)?.[0]
  const language = /\b(tamil|hindi|telugu|malayalam|english|kannada)\b/i.exec(name)?.[0].toLowerCase()
  let wanted = norm(name.replace(year ?? '', '').replace(language ?? '', ''))
  if (/[\u0B80-\u0BFF]/.test(wanted)) wanted = norm((await englishTitle(wanted)) ?? wanted)
  wanted = ALIASES[wanted] ?? wanted
  if (!wanted) return []
  type Page = { title: string; description?: string; index?: number }
  const search = async (gsrsearch: string) => (await api<{ query?: { pages?: Page[] } }>({ action: 'query', generator: 'search', gsrsearch, gsrlimit: '15', prop: 'description' })).query?.pages ?? []
  const own = (p: Page) => nameKey(filmName(p.title)) === nameKey(wanted)
  let pages = await search(`${wanted} ${language ?? ''} film`)
  // short names ("3") drown in the general search: ask for the title itself
  if (!pages.some(own)) pages = await search(`intitle:"${wanted}" ${language ?? 'Tamil'} film`)
  if (!pages.some(own)) pages = await search(`${wanted.split(' ').map((w) => `${w}~`).join(' ')} film`)      // spelling variants
  const key = nameKey(wanted), slack = key.length >= 9 ? 2 : key.length >= 5 ? 1 : 0
  const close = (p: Page) => distance(nameKey(filmName(p.title)), key) <= slack
  const named = o.near && !pages.some(own) ? close : own
  let films = pages
    .filter((p) => named(p) && /\bfilm\b/i.test(`${p.description ?? ''} ${/\(([^)]*)\)\s*$/.exec(p.title)?.[1] ?? ''}`) && !/soundtrack|album|song/i.test(p.description ?? ''))
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => ({ page: p.title, title: p.title.replace(/\s*\([^)]*\)\s*$/, ''), year: Number(/\b(19|20)\d\d\b/.exec(`${p.description ?? ''} ${p.title}`)?.[0]) || undefined, description: p.description ?? 'film' }))
  if (year && films.some((f) => String(f.year) === year)) films = films.filter((f) => String(f.year) === year)
  if (films.length < 2) return films
  // Several films share the name: read them, and prefer the asked (else your discovery) language and a real track list.
  const prefer = language ?? useApp.getState().settings.musicLanguage ?? 'tamil'
  const texts = await wikitexts(films.slice(0, 8).map((f) => f.page))
  const inLanguage = films.filter((f) => (filmLanguage(texts.get(f.page) ?? '') || f.description.toLowerCase()).includes(prefer))
  const pool = inLanguage.length ? inLanguage : films
  const listed = pool.filter((f) => parseSoundtrack(texts.get(f.page) ?? '').songs.length)
  return listed.length ? listed : pool
}

const ALIASES: Record<string, string> = { vip: 'velaiilla pattadhari', 'vip 2': 'velaiilla pattadhari 2' }
/** The English article title for a name written in Tamil. */
async function englishTitle(tamil: string): Promise<string | null> {
  try {
    const base = 'https://www.wikidata.org/w/api.php?format=json&origin=*&'
    const found = (await (await fetch(`${base}${new URLSearchParams({ action: 'wbsearchentities', search: tamil, language: 'ta', limit: '5' })}`)).json()) as { search?: { id: string }[] }
    if (!found.search?.length) return null
    const got = (await (await fetch(`${base}${new URLSearchParams({ action: 'wbgetentities', ids: found.search.map((x) => x.id).join('|'), props: 'sitelinks', sitefilter: 'enwiki' })}`)).json()) as { entities?: Record<string, { sitelinks?: { enwiki?: { title: string } } }> }
    const title = found.search.map((x) => got.entities?.[x.id]?.sitelinks?.enwiki?.title).find(Boolean)
    return title ? filmName(title) : null
  } catch { return null }
}

const plain = (s: string) => s
  .replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>|<!--[\s\S]*?-->/g, '')
  .replace(/\{\{\s*(?:hlist|plainlist|flatlist|ubl|unbulleted list)\s*\|([\s\S]*?)\}\}/gi, (_m, x: string) => x.replace(/\|/g, ', '))
  .replace(/\{\{[^{}]*\}\}/g, '')
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
  .replace(/<br\s*\/?>/gi, ', ').replace(/<[^>]+>/g, '').replace(/'{2,}/g, '').replace(/^[\s*"“]+|[\s"”,]+$/g, '').replace(/\s*\n\*?\s*/g, ', ').replace(/\s+/g, ' ').trim()

/** The whole `{{…}}` template starting at `from`, honouring templates inside it. */
function template(text: string, from: number) {
  let depth = 0
  for (let i = from; i < text.length - 1; i++) {
    if (text[i] === '{' && text[i + 1] === '{') { depth++; i++ } else if (text[i] === '}' && text[i + 1] === '}') { depth--; i++; if (!depth) return text.slice(from, i + 1) }
  }
  return text.slice(from)
}
function fields(body: string) {
  const out: Record<string, string> = {}
  let depth = 0; let part = ''
  const parts: string[] = []
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2)
    if (two === '{{' || two === '[[') { depth++; part += two; i++ } else if (two === '}}' || two === ']]') { depth--; part += two; i++ } else if (body[i] === '|' && depth === 0) { parts.push(part); part = '' } else part += body[i]
  }
  parts.push(part)
  for (const p of parts) { const eq = p.indexOf('='); if (eq > 0) out[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim() }
  return out
}
const duration = (s = '') => { const m = /(\d{1,2}):(\d\d)/.exec(s); return m ? (Number(m[1]) * 60 + Number(m[2])) * 1000 : undefined }

/**
 * Reads one "Track listing" table: the one under a heading naming `language`, else the first (the original; dubbed
 * versions come after it).
 */
export function parseSoundtrack(wikitext: string, language?: string): { composer?: string; songs: Song[] } {
  const composer = plain(/\|\s*(?:music|composer)\s*=([^\n]*(?:\n\s*\*[^\n]*|\n[^|}\n][^\n]*)*)/i.exec(wikitext)?.[1] ?? '') || undefined
  const tables = [...wikitext.matchAll(/\{\{\s*track\s*list(?:ing)?\b/gi)].map((m) => m.index)
  const heading = (i: number) => wikitext.slice(0, i).match(/^==+[^=\n]+==+/gm)?.pop()?.toLowerCase() ?? ''
  const at = (language ? tables.find((i) => heading(i).includes(language)) : undefined) ?? tables[0] ?? -1
  if (at < 0) return { composer, songs: [] }
  const f = fields(template(wikitext, at).slice(2, -2))
  const songs: Song[] = []
  for (let n = 1; n <= 60; n++) {
    let title = plain(f[`title${n}`] ?? '')
    if (!title) continue
    const note = plain(f[`note${n}`] ?? '')
    if (note && songs.some((s) => s.title === title)) title = `${title} (${note})`
    const singers = plain(f[`extra${n}`] ?? f[`singer${n}`] ?? '')
    const lyricist = plain(f[`lyrics${n}`] ?? ''); const composer = plain(f[`music${n}`] ?? '')
    songs.push({ title, ...(singers ? { singers } : {}), ...(lyricist ? { lyricist } : {}), ...(composer ? { composer } : {}), ...(duration(f[`length${n}`]) ? { durationMs: duration(f[`length${n}`]) } : {}) })
  }
  return { composer, songs }
}

async function wikitext(page: string): Promise<string> {
  const r = await api<{ parse?: { wikitext?: string }; error?: { code?: string } }>({ action: 'parse', page, prop: 'wikitext', redirects: '1' })
  return r.parse?.wikitext ?? ''
}
export async function soundtrackOf(film: Pick<Film, 'page' | 'title'>): Promise<Soundtrack> {
  const language = useApp.getState().settings.musicLanguage ?? 'tamil'
  const text = await wikitext(film.page)
  const main = parseSoundtrack(text, language)
  if (main.songs.length) return { ...main, url: wikiUrl(film.page) }
  // some films keep the soundtrack on its own article
  const page = soundtrackLink(text) ?? `${film.title} (soundtrack)`
  const own = parseSoundtrack(await wikitext(page), language)
  return own.songs.length ? { composer: main.composer ?? own.composer, songs: own.songs, url: wikiUrl(page) } : { composer: main.composer, songs: [], url: wikiUrl(film.page) }
}

/**
 * A freely licensed picture for an article, with its licence and author. Film posters are not free, so they are never taken.
 */
export async function freeImage(page: string): Promise<Art | null> {
  const r = await api<{ query?: { pages?: { thumbnail?: { source: string }; pageimage?: string }[] } }>({ action: 'query', titles: page, redirects: '1', prop: 'pageimages', piprop: 'thumbnail|name', pithumbsize: '600', pilicense: 'free' })
  const p = r.query?.pages?.[0]
  if (!p?.thumbnail || !p.pageimage) return null
  const info = await api<{ query?: { pages?: { imageinfo?: { descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[] }[] } }>({ action: 'query', titles: `File:${p.pageimage}`, prop: 'imageinfo', iiprop: 'url|extmetadata' })
  const i = info.query?.pages?.[0]?.imageinfo?.[0]
  const license = i?.extmetadata?.LicenseShortName?.value
  if (!license) return null                                              // no stated licence: not used
  return { url: p.thumbnail.source, source: i?.descriptionurl ?? wikiUrl(page), license, credit: plain(i?.extmetadata?.Artist?.value ?? '').slice(0, 80) || undefined }
}
