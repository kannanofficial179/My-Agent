/**
 * Bobo looks for a film it is allowed to keep, in Hobbay's own browser, where the person can watch it work: which film, search, open pages,
 * read their licence, find the file, check it, then hand it to the one download manager. Nothing is said that was not seen on the way.
 */
import { humanCheck } from '@/browser/analyse'
import { stop, wait, type AgentDeps, type Report } from '@/browser/bobo/agent'
import { back, see } from '@/browser/live/agent'
import { call, probeFile, type Probe } from '@/browser/live/client'
import { toContent } from '@/browser/live/provider'
import { begin, did, note, tally, useTasks, visited } from '@/browser/live/tasks'
import { provider, webProvider } from '@/browser/provider'
import * as b from '@/browser/store'
import { BrowserError, type TaskItem, type TaskRow } from '@/browser/types'
import { hostOf, searchUrl } from '@/browser/url'
import { bytes, kindFor } from '@/cloud/logic'
import { useApp } from '@/store/app'
import { arrived, copyOf, dataUrl, downloadEnded, downloadVideo, loadOffline } from '@/streaming/downloads'
import * as lib from '@/streaming/library'
import { space, SPARE } from '@/streaming/offline'
import { spell, type FilmAsk } from './ask'
import { deeper, filesOn, isAbout, ranked, type FilmFile } from './files'
import { filmIO, identify, key, nameFilm, type Film } from './identify'
import { isOfficial, isPirate, isReviewed, licenceOn, mayKeep, serviceOf, type Seen } from './rights'

/** What was talked about last, for "in 1080p", "another source" and "save it to my cloud". */
export interface LastFilm { ask: FilmAsk; film?: Film; video?: string; seen: string[]; at: number; /** Films to choose from, when a name fits several. */ choose?: Film[] }
let last: LastFilm | null = null
export const lastFilm = () => (last && Date.now() - last.at < 30 * 60_000 ? last : null)
export const setLast = (l: LastFilm | null) => { last = l }
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const MOST_PAGES = 8

type Page = Seen & { links: { text: string; url: string; by?: string }[]; wall?: string }
/** Opens a page on screen and reads it, with every link to a file on it. */
async function open(url: string, d: AgentDeps): Promise<Page> {
  d.report(`Open ${hostOf(url)}`, 'moving'); (await d.mayRead(hostOf(url))).done(); b.open(url)
  if (provider().live) {
    const p = await see(d), more = await call<{ links: { text: string; url: string; by?: string }[] }>({ cmd: 'files', tab: b.activeTab()!.id }, d.signal)
    return { ...toContent(p), links: [...more.links, ...p.links], wall: p.wall === 'captcha' || humanCheck(toContent(p)) ? 'captcha' : p.wall }
  }
  const p = await b.readPage(url, d.signal); visited(p.url, p.title, true); return p
}
/** Looks at a file without fetching it. Without the live browser only sites that allow it can be asked. */
async function look(url: string, d: AgentDeps): Promise<Probe | null> {
  if (provider().live) return probeFile(url, d.signal)
  try {
    const r = await filmIO.fetch(url, { headers: { Range: 'bytes=0-1023' }, signal: AbortSignal.any([d.signal, AbortSignal.timeout(15_000)]), credentials: 'omit' }); void r.body?.cancel().catch(() => undefined)
    const type = (r.headers.get('content-type') ?? '').split(';')[0].toLowerCase(); return { status: r.status, url: r.url || url, name: '', type, size: Number(/\/(\d+)$/.exec(r.headers.get('content-range') ?? '')?.[1]) || 0, resumes: r.status === 206, kind: /^video\//.test(type) ? type : '' }
  } catch { stop(d.signal); return null }
}
interface Hit { title: string; url: string }
/** `wall`: a search site wants to know that a person is asking. That is left to the person. */
async function search(q: string, title: string, d: AgentDeps): Promise<{ hits: Hit[]; wall?: string }> {
  let wall: string | undefined; const about = (l: Hit[]) => l.some((h) => ` ${key(h.title)} `.includes(` ${key(title)} `)), own = async () => (await webProvider.search(q, d.signal)).map((h) => ({ title: `${h.title} ${h.snippet ?? ''}`, url: h.url }))
  d.report(`Search the web for “${cut(q, 60)}”`, 'moving')
  if (!provider().live) return { hits: await own() }
  const seen = await d.mayRead('the search engine'); seen.done()
  for (const engine of ['duckduckgo', 'bing']) {
    b.open(searchUrl(q, engine), `${q} – search`); let p = await see(d); const away = () => p.links.filter((l) => !hostOf(l.url).endsWith(hostOf(p.url).split('.').slice(-2).join('.'))).length
    for (let i = 0; i < 4 && away() < 4 && !p.wall; i++) { await wait(900, d.signal); p = await see(d) }          // the results come a moment after the page
    if (p.wall || humanCheck(toContent(p))) { wall ??= hostOf(p.url); did(`Search on ${hostOf(p.url)}`, false, 'It asks to check that you are a person. I leave that to you.'); continue }
    const own = hostOf(p.url).split('.').slice(-2).join('.'), by = new Map<string, string>(); for (const l of p.links) if (hostOf(l.url) && !hostOf(l.url).endsWith(own)) by.set(l.url, `${by.get(l.url) ?? ''} ${l.text}`.trim())
    const l = [...by].map(([url, title]) => ({ url, title })); if (about(l)) return { hits: l }
    did(`Search on ${hostOf(p.url)}`, false, 'Its results were not about this film.')
  }
  try { const l = await own(); if (about(l)) return { hits: l } } catch { stop(d.signal) }
  return { hits: [], wall }
}
/** A mistake on the way to one page ends that page, not the search; losing the browser waits for it to come back. */
async function attempt<T>(d: AgentDeps, label: string, run: () => Promise<T>): Promise<T | null> {
  for (let again = false; ; again = true) try { await d.unpaused(); stop(d.signal); return await run() } catch (e) {
    stop(d.signal); if (e instanceof BrowserError && ['stopped', 'paused', 'declined'].includes(e.code)) throw e
    if (e instanceof BrowserError && (e.code as string) === 'unknown') throw new BrowserError('lost', 'The live browser running on this computer is an older version that can’t fetch films. Close it and start it again, then ask me again.')
    if (e instanceof BrowserError && e.code === 'lost') { if (!again && await back(d)) { note({ state: 'RUNNING' }); continue } throw e }
    did(label, false, e instanceof Error ? e.message : 'It did not work.'); return null
  }
}
/** The film's poster from TMDB, small and kept with the film. Without one, a picture from the film itself is used. */
async function poster(f: Film): Promise<string | undefined> {
  if (!f.tmdb) return undefined
  try { const r = await filmIO.fetch(`/api/tmdb?id=${f.tmdb}`), p = r.ok ? (await r.json() as { poster_path?: string }).poster_path : null; if (!p || !/^\/[\w.-]+$/.test(p)) return undefined; const i = await filmIO.fetch(`https://image.tmdb.org/t/p/w342${p}`); return i.ok ? await dataUrl(await i.blob()) : undefined } catch { return undefined }
}

export async function runFilm(a: FilmAsk, d: AgentDeps, from?: TaskRow | null): Promise<Report> {
  begin(spell(a), from); note({ film: a, state: 'UNDERSTANDING', items: [], steps: [], pages: [], plan: ['Find out which film it is', 'Search the web', 'Check where it may be downloaded', 'Download and check the file'] }); await loadOffline()
  const done: string[] = [], steps = useTasks.getState, skip = new Set(a.skip ?? []); last = { ask: a, seen: [...skip], at: Date.now() }
  const ok = (label: string, plan?: string[]) => { did(label, true); done.push(label); if (plan) note({ plan }) }
  const end = (status: Report['status'], text: string, state: TaskRow['state'], more: Partial<TaskRow> & { chips?: string[] } = {}): Report => { const { chips, ...row } = more; note({ state, answer: text, now: undefined, plan: [], ...row }); last!.at = Date.now(); const n = tally(steps().task!); return { status, text: `${text}${n && !row.question ? `\n\n${n}` : ''}`, question: row.question, done, chips } }

  // ---------- which film
  d.report(`Find out which film “${cut(a.title, 50)}” is`, 'reading'); d.progress?.(0.05)
  let films: Film[] = [], down = false; try { films = await identify(a, d.signal) } catch { stop(d.signal); down = true }
  if (films.length > 1) { last.choose = films; const q = `There is more than one film called “${a.title}”:\n${films.map((f, i) => `${i + 1}. ${nameFilm(f)}`).join('\n')}\nWhich one do you mean?`; return end('needs_user', q, 'WAITING_FOR_USER', { question: q, chips: films.slice(0, 4).map((f) => `${f.title}${f.year ? ` ${f.year}` : ''}`) }) }
  const f: Film = films[0] ?? { title: a.title, year: a.year, languages: [], cast: [], names: [a.title], rights: { kind: 'unknown' }, official: [], pages: [] }; last.film = f
  if (a.language) { const w = f.languages.filter((x) => x.toLowerCase() === a.language); if (w.length) f.languages = w }
  const lang = a.language ? a.language[0].toUpperCase() + a.language.slice(1) : f.languages[0]
  if (films.length) ok(`Identified ${nameFilm(f)}`, ['Search the web', 'Check where it may be downloaded', 'Download and check the file']); else did('Identify the film', false, down ? 'The film database did not answer.' : 'It is not in the film database under that name.')
  const had = f.id ? (await lib.listVideos()).find((v) => v.origin?.film === f.id && copyOf(v.id)?.status === 'completed') : undefined
  if (had && !a.skip?.length && !a.episode && (!a.quality || had.file?.height === a.quality)) { last.video = had.id; return end('complete', `${nameFilm(f)} is already on this device (${bytes(copyOf(had.id)!.size)}), ready to watch offline.`, 'COMPLETED', { chips: ['Play my downloaded videos'] }) }

  // ---------- where it might be
  note({ state: 'RUNNING' }); d.progress?.(0.12)
  const name = `${f.title}${f.year ? ` ${f.year}` : ''}`, ep = a.episode ? ` ${a.season ? `season ${a.season} ` : ''}episode ${a.episode}` : '', free = f.rights.kind === 'free'
  // plain words: with quotes and "OR" the search engines find nothing for a short title
  let { hits, wall } = await attempt(d, 'Search the web', () => search(`${name}${ep}${lang && !free ? ` ${lang}` : ''} film ${free ? 'download public domain creative commons' : 'official download'}`, f.title, d)) ?? { hits: [] as Hit[] }
  if (hits.length) ok(`Searched the web: ${hits.length} links read`)
  const mine = (t: string) => ` ${key(t)} `.includes(` ${key(f.title)} `), services = new Map<string, string>(); let pirates = 0
  const queue: string[] = [], put = (u: string) => { const x = u.replace(/#.*$/, ''); if (/^https?:/.test(x) && !queue.includes(x) && !skip.has(x) && !skip.has(hostOf(x))) queue.push(x) }
  for (const u of a.official ? f.official : [...f.pages, ...f.official]) put(u)
  for (const h of hits) {
    if (isPirate(h.url, h.title)) { pirates++; continue }
    const s = serviceOf(h.url); if (s) { if (mine(h.title) && !services.has(s)) services.set(s, h.url); continue }
    if (a.official ? isOfficial(h.url, f) : mine(h.title) && (isReviewed(h.url) || isOfficial(h.url, f) || /\b(?:download|public domain|creative commons|free|official)\b/i.test(h.title))) put(h.url)
  }

  // ---------- read the pages; only one that shows a permission may be downloaded from
  const found: { page: Page; files: FilmFile[]; licence: string; why: string; url?: string }[] = [], enough = () => found.some((x) => x.files.some((y) => (a.quality ? y.height === a.quality : (y.height ?? 0) <= 1080 && ['mp4', 'webm', 'm4v'].includes(y.ext)))); const no: string[] = []; let halted = ''
  for (const url of queue.slice(0, MOST_PAGES)) {
    d.progress?.(0.2 + 0.4 * queue.indexOf(url) / Math.min(MOST_PAGES, queue.length)); const host = hostOf(url), p = await attempt(d, `Open ${host}`, () => open(url, d)); if (!p) continue
    if (p.wall === 'captcha') { did(`Read ${host}`, false, 'It asks to check that you are a person. I leave that to you.'); halted = host; continue }
    if (f.official.some((o) => hostOf(o) === host) && !isOfficial(p.url, f)) f.official.push(p.url)             // the film's own address leads here
    d.report(`Check the permission on ${host}`, 'verifying')
    if (!isAbout(p, f)) { did(`Read “${cut(p.title || host, 60)}”`, false, 'It is not about this film.'); continue }
    const v = mayKeep(f, p); if (!v.ok) { did(`Check the permission on ${host}`, false, v.why); no.push(v.why); continue }
    ok(`Permission found on ${host}: ${v.licence}`)
    let files = filesOn(p.links, f, a)
    if (!files.some((x) => ['mp4', 'webm', 'm4v'].includes(x.ext)) || a.quality && !files.some((x) => x.height === a.quality)) for (const u of deeper(p)) { const q = await attempt(d, `Open the downloads of ${host}`, () => open(u, d)); if (q) files = [...files, ...filesOn(q.links, f, a).filter((x) => !files.some((y) => y.url === x.url))] }
    if (!files.length) { did(`Look for the film’s file on ${host}`, false, 'The page has no file to download.'); no.push(`${host} allows it but offers no file.`); continue }
    ok(`${files.length} file${files.length === 1 ? '' : 's'} on ${host}`); note({ items: [...steps().task!.items, { title: cut(p.title || host, 120), url: p.url, facts: { Permission: v.licence, Files: String(files.length) } } satisfies TaskItem] })
    found.push({ page: p, files, licence: v.licence, why: v.why, url: licenceOn(p)?.url }); if (enough()) break
  }
  if (!found.length) {
    if (!hits.length && wall && !from) b.open(searchUrl(`${name} film`, 'duckduckgo'))                          // the check itself, for the person to answer
    if (!hits.length && wall && !from) return end('needs_user', `${wall} asks to check that a person is searching. I don’t get around those, so I couldn’t search the web for ${nameFilm(f)} yet. Answer the check in the browser, then say “continue”.`, 'WAITING_FOR_USER', { question: 'Please answer the check in the browser, then say “continue”.' })
    if (halted) return end('needs_user', `${halted} asks to check that you are a person. I don’t get around those. Do it in the page, then say “continue”.`, 'WAITING_FOR_USER', { question: 'Please answer the check on the page, then say “continue”.' })
    // no permission found: say so, and where it can be watched instead
    if (!services.size) { const more = await attempt(d, 'Search where it can be watched', () => search(`${name}${lang ? ` ${lang}` : ''} movie watch online`, f.title, d)); if (more?.hits.length) hits = more.hits; for (const h of more?.hits ?? []) { const s = serviceOf(h.url); if (s && mine(h.title) && !services.has(s)) services.set(s, h.url) } }
    for (const [s, u] of services) note({ items: [...steps().task!.items, { title: `${f.title} on ${s}`, url: u, facts: { Kind: 'Streaming service' } }] })
    const why = f.rights.kind === 'protected' ? 'It is recorded as a copyrighted film.' : f.rights.kind === 'free' ? `It is recorded as ${f.rights.label}, but no page I read offers the file with that permission.` : films.length ? 'Nothing records it as free to download.' : down ? 'The film database did not answer just now, so I can’t confirm any permission. Please try again in a moment.' : 'I couldn’t find a record of this film, so I can’t confirm any permission.'
    return end('partial', `I looked for ${nameFilm(f)} and found no permitted download${a.skip?.length ? ' besides the one before' : ''}, so nothing was downloaded. ${why}${no.length ? ` ${[...new Set(no)].slice(0, 2).join(' ')}` : ''}${pirates ? ` I skipped ${pirates} result${pirates === 1 ? '' : 's'} that looked like pirate copies.` : ''}${services.size ? `\n\nThe search lists it on ${[...services.keys()].slice(0, 5).join(', ')}. If you have an account there, its own app may offer an offline download.` : hits.length ? '\n\nI found no streaming service for it either.' : '\n\nThe web search gave no usable results just now, so I only checked the film’s public record. Try again later for a wider search.'}`, 'COMPLETED', { chips: services.size ? undefined : ['Search movies available for offline download'] })
  }

  // ---------- the file itself
  d.progress?.(0.65); d.report('Check the video file', 'verifying'); note({ plan: ['Check the video file', 'Download and check it'] })
  const room = await space(), free0 = room.free === null ? Infinity : Math.max(0, room.free - SPARE), good: { f: FilmFile; p: Probe }[] = []; let big = 0, blocked = false
  for (const x of ranked(found.flatMap((s) => s.files), a.quality).slice(0, 6)) {
    const p = await attempt(d, `Check ${cut(x.name, 50)}`, () => look(x.url, d)); if (!p) { blocked ||= !provider().live; continue }
    if (p.status >= 400 || !p.kind) { did(`Check ${cut(x.name, 50)}`, false, p.status >= 400 ? `The site answered with an error (${p.status}).` : 'It is not a video file.'); continue }
    if (p.size > free0) { big = big ? Math.min(big, p.size) : p.size; did(`Check ${cut(x.name, 50)}`, false, `It needs ${bytes(p.size)} and ${bytes(free0)} is free.`); continue }
    if (p.size && p.size < 200_000) { did(`Check ${cut(x.name, 50)}`, false, 'It is too small to be the film.'); continue }
    good.push({ f: x, p }); break
  }
  const pick = good[0], best = found.find((s) => s.files.includes(pick?.f)) ?? found[0], host = hostOf(best.page.url); last.seen = [...skip, best.page.url.replace(/#.*$/, ''), host]
  if (!pick) return end('partial', big ? `I found ${nameFilm(f)} on ${host}, and it may be downloaded, but it needs ${bytes(big)} and Hobbay can use ${bytes(free0)} on this device. Nothing was downloaded.` : blocked ? `${host} offers ${nameFilm(f)} and allows the download, but it doesn’t let a web page save the file. Turn on the live browser on a computer, then ask me again.` : `${host} allows the download of ${nameFilm(f)}, but none of its files could be opened as a video. Nothing was downloaded.`, 'FAILED', { error: 'No usable file.' })
  const size = pick.p.size ? bytes(pick.p.size) : 'size not given', res = pick.f.height ? `${pick.f.height}p, ` : '', ext = pick.f.ext.toUpperCase(); ok(`Checked the file: ${res}${ext}, ${size}`)

  // ---------- where it goes; nothing leaves for the cloud unasked
  const dest = a.to ?? (useApp.getState().settings.streamDest === 'cloud' ? 'cloud' : useApp.getState().settings.streamDest === 'device' ? 'device' : undefined), odd = a.quality && pick.f.height !== a.quality
  const facts = `${nameFilm(f)}\n${res}${ext}, ${size}, from ${hostOf(pick.p.url) === host ? host : `${host} (file on ${hostOf(pick.p.url)})`}\n${best.why}${f.rights.where ? ` Other countries may differ.` : ''}${odd ? `\nI found no working ${a.quality}p copy${pick.f.height ? `; this one is ${pick.f.height}p` : '; this one doesn’t say its size'}.` : ''}`
  if (dest !== 'device' || odd || f.rights.where) { note({ state: 'WAITING_FOR_USER' }); const yes = await d.ask(`${dest === 'cloud' ? 'Download this film and then send it to My Cloud?' : 'Download this film to this device?'}\n${facts}`); stop(d.signal); note({ state: 'RUNNING' }); if (!yes) return end('complete', `Okay, I did not download ${nameFilm(f)}. It is at ${host} if you change your mind.`, 'COMPLETED') }
  d.report('Prepare the storage', 'working'); d.progress?.(0.75)
  const mime = kindFor({ name: pick.f.name, type: '' })?.mime ?? (/^video\//.test(pick.p.type) ? pick.p.type : 'video/mp4')
  const video = await lib.addFilm({ film: f.id, title: `${f.title}${a.episode ? ` – ${a.season ? `Season ${a.season}, ` : ''}Episode ${a.episode}` : ''}`, url: pick.f.url, name: pick.f.name.slice(-150), mime, size: pick.p.size, height: pick.f.height, year: f.year, language: lang, category: a.episode ? 'serial' : 'movie', description: f.about, art: await poster(f), via: provider().live ? 'live' : undefined, page: best.page.url, licence: best.licence, licenceUrl: best.url }); last.video = video.id
  const r = await downloadVideo(video); if (!r.ok) return end('partial', `${nameFilm(f)} could not be downloaded. ${r.error}`, 'FAILED', { error: r.error })
  // a small film is waited for; a long one goes on by itself while the person does something else
  let patient = true; const over = downloadEnded(video.id, (x) => { if (patient && !d.signal.aborted) { const got = arrived(x), k = x.size ? got / x.size : 0; d.report(x.status === 'checking' ? 'Check the downloaded file' : `Download “${cut(f.title, 40)}”: ${bytes(got)}${x.size ? ` of ${bytes(x.size)} (${Math.floor(k * 100)}%)` : ''}`, x.status === 'checking' ? 'verifying' : 'working'); d.progress?.(0.75 + 0.25 * k, k) } })
  const first = await Promise.race([over, wait(12_000, d.signal).then(() => null).catch(() => null)]); patient = false; if (d.signal.aborted) { const { cancelDownload } = await import('@/streaming/downloads'); await cancelDownload(video.id); stop(d.signal) }
  if (first) return finish(first.status === 'completed')
  ok('Download started'); void over.then((x) => later(x?.status, f, video.id, dest === 'cloud')); const c = copyOf(video.id)
  return end('complete', `I found ${nameFilm(f)} on ${host} and it is downloading now${c?.size ? `: ${bytes(arrived(c))} of ${bytes(c.size)} (${Math.floor(arrived(c) / c.size * 100)}%)` : ''}. ${best.why}${dest === 'cloud' ? ' When it is finished I will send it to My Cloud.' : ''} Keep Hobbay open; you can do other things meanwhile, and I will tell you when it is ready.`, 'COMPLETED', { evidence: best.url ? undefined : licenceOn(best.page)?.quote, chips: ['Show the download progress'] })

  async function finish(good: boolean): Promise<Report> {
    const x = copyOf(video.id)
    if (!good || !x) return end('partial', `The download of ${nameFilm(f)} did not finish. ${x?.error ?? (x?.status === 'paused' ? 'It is paused, and what has arrived is kept.' : 'It was cancelled.')} You can take it up again under Streaming → Downloads.`, 'PAUSED', { error: x?.error, chips: ['Find another authorized source'] })
    ok(`Downloaded and checked: ${bytes(x.size)}`); if (dest === 'cloud') void toCloud(f, video.id)
    return end('complete', `Downloaded ${nameFilm(f)}: ${bytes(x.size)} from ${host}. ${best.why} ${shape(x.opens, x.duration, f)}${dest === 'cloud' ? ' I am sending it to My Cloud now and will tell you when it is there.' : ''}`, 'COMPLETED', { chips: ['Play my downloaded videos', 'Show my downloaded movies'] })
  }
}
/** What the finished file showed about itself. */
function shape(opens: boolean | undefined, sec: number | undefined, f: Film): string {
  if (opens === false) return 'It is stored in full, but this browser can’t play this kind of video.'
  const short = sec && f.minutes && sec / 60 < f.minutes * 0.8; return short ? `It runs only ${Math.round(sec / 60)} of the film’s ${Math.round(f.minutes!)} minutes, so it may not be the whole film.` : 'It opens, and it plays without the internet from Streaming → Downloads.'
}
const tell = (title: string, body: string, kind: 'success' | 'warn' = 'success') => useApp.getState().notify({ title, body, kind })
async function later(status: string | undefined, f: Film, id: string, cloud: boolean) {
  const x = copyOf(id)
  if (status === 'completed') { tell('Film downloaded', `“${f.title}” (${bytes(x!.size)}). ${shape(x!.opens, x!.duration, f)}`); if (cloud) await toCloud(f, id) } else if (status === 'failed' || status === 'nospace') tell('Film not downloaded', `“${f.title}”: ${x?.error ?? 'the download did not finish.'}`, 'warn')
}
async function toCloud(f: Film, id: string) {
  try { const v = await lib.getVideo(id), { uploadsEnded } = await import('@/cloud/uploads'), [end] = await uploadsEnded([await lib.saveToCloud(v!)], () => undefined, new AbortController().signal); if (end?.status === 'completed') tell('Saved to My Cloud', `“${f.title}” is in your private cloud.`); else tell('Not in My Cloud', end?.error || `“${f.title}” was not uploaded. The copy on this device is complete.`, 'warn') } catch (e) { tell('Not in My Cloud', e instanceof Error ? e.message : 'The upload did not start.', 'warn') }
}
