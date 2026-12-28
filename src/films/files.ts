/** Which of the files on a page is the film, and which one to take. Pure. */
import type { FilmAsk } from './ask'
import type { Film } from './identify'
import { key } from './identify'

export interface FilmFile { url: string; name: string; ext: string; /** Lines, when its name or its row on the page says so. */ height?: number; size?: number }
const EXT = /\.(mp4|m4v|webm|mkv|ogv|avi|mov|mpe?g)$/i, PART = /\b(?:trailer|teaser|sample|promo|clip|making|behind|interview|commentary|documentary|deleted|bonus|extras?|thumbs?|screen ?cap|animatic)\b/i
/** How well this browser is likely to play it. */
const PLAYS: Record<string, number> = { mp4: 5, m4v: 5, webm: 5, mov: 3, mkv: 2, ogv: 1, avi: 0, mpg: 0, mpeg: 0 }
export const heightIn = (s: string): number | undefined => { const n = /(?:^|[^\d])(2160|1440|1080|720|576|540|480|360|240|144)\s?[pi](?:$|[^a-z\d])/i.exec(s)?.[1]; if (n) return Number(n); if (/(?:^|[^a-z\d])(?:4k|uhd)(?:$|[^a-z\d])/i.test(s)) return 2160; const w = /(?:^|\D)(\d{3,4})\s?[x×]\s?(\d{3,4})(?:\D|$)/i.exec(s.replace(/,/g, '')); if (w) return Number(w[2]); return /[^a-z\d]512kb[^a-z\d]/i.test(s) ? 240 : undefined }
const clean = (raw: string) => { try { const u = new URL(raw); for (const k of [...u.searchParams.keys()]) if (/^utm_/.test(k)) u.searchParams.delete(k); u.hash = ''; return u } catch { return null } }

export function filesOn(links: { text: string; url: string; by?: string }[], film: Pick<Film, 'title' | 'names'>, a: FilmAsk): FilmFile[] {
  const out = new Map<string, FilmFile>(), own = key(film.title)
  for (const l of links) {
    const u = clean(l.url); if (!u || !/^https?:$/.test(u.protocol)) continue; let name = u.pathname.split('/').pop() ?? ''; try { name = decodeURIComponent(name) } catch { /* as it is */ }
    const ext = EXT.exec(name)?.[1].toLowerCase(); if (!ext || /\/wiki\//.test(u.pathname)) continue
    const said = `${name.replace(/[_.]+/g, ' ')} ${l.text}`, part = PART.exec(said)?.[0]; if (part && !own.includes(part.toLowerCase())) continue
    if (a.episode) { const e = /s\d{1,2} ?e(?:p)? ?0*(\d{1,3})|(?:episode|ep|part) ?0*(\d{1,3})/i.exec(said); if (Number(e?.[1] ?? e?.[2]) !== a.episode) continue }
    const height = heightIn(`${name.replace(/_/g, ' ')} ${l.text}`) ?? heightIn(l.by ?? ''); if (!out.has(u.href)) out.set(u.href, { url: u.href, name, ext, ...(height ? { height } : {}) })
  }
  return [...out.values()]
}
/** Best first: what was asked for, else a good picture that isn't needlessly large, in a kind this browser plays. */
export function ranked(l: FilmFile[], want?: number): FilmFile[] {
  const fit = (f: FilmFile) => { const h = f.height; if (want) return h === want ? 100 : h === undefined ? 30 : 60 - Math.abs(Math.log2(h / want)) * 20; return h === undefined ? 40 : h > 1080 ? 25 : 40 + h / 1080 * 20 }
  return [...l].sort((a, b) => fit(b) + (PLAYS[b.ext] ?? 0) * 8 - fit(a) - (PLAYS[a.ext] ?? 0) * 8)
}
/** Whether a page is about this film: its name is in the title or a heading, and no other year stands beside it. */
export function isAbout(p: { title: string; url: string; blocks: { h?: number; text: string }[] }, f: Pick<Film, 'title' | 'names' | 'year'>): boolean {
  const heads = [p.title, ...p.blocks.filter((b) => b.h && b.h <= 2).map((b) => b.text)], names = [f.title, ...f.names].map(key).filter((n) => n.length > 1)
  const hit = heads.find((h) => { const k = ` ${key(h)} `; return names.some((n) => k.includes(` ${n} `)) }); if (!hit) return false
  const years = [...hit.matchAll(/\b(?:18|19|20)\d\d\b/g)].map((m) => Number(m[0])).filter((y) => !key(f.title).includes(String(y))); return !f.year || !years.length || years.some((y) => Math.abs(y - f.year!) <= 1)
}
const DEEPER = /^(?:show all(?: files)?|all files|view all|download(?:s|ing)?(?: (?:the )?(?:film|movie|video|page|options?|files?|now|it))?|get (?:the )?(?:film|movie)|watch (?:&|and|\/) download|files|media)$/i
/** Where the page says its downloads are, when the files themselves aren't on it. Stays on the same site. */
export function deeper(p: { url: string; links: { text: string; url: string }[] }): string[] {
  const site = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '').split('.').slice(-2).join('.') } catch { return '' } }, here = site(p.url)
  return [...new Set(p.links.filter((l) => DEEPER.test(l.text.replace(/[»›>→↓]+/g, '').trim()) && site(l.url) === here && !/\.(?:zip|torrent|jpe?g|png|xml|sqlite)$/i.test(l.url) && l.url.replace(/#.*$/, '') !== p.url.replace(/#.*$/, '')).map((l) => l.url.replace(/#.*$/, '')))].slice(0, 2)
}
