/** Chat ⇄ the film agent: which messages are about finding a film, what a follow-up refers to, and the reply. */
import { go } from '@/agent/nav'
import { runBrowser, type BrowserReply } from '@/browser/bobo/flow'
import { canLive, connect, turnOn } from '@/browser/live/client'
import { bytes } from '@/cloud/logic'
import { isRunning } from '@/control/engine'
import { lockedOf } from '@/privacy/store'
import { useApp } from '@/store/app'
import { assistantMayUse } from '@/studio/store'
import { arrived, busy, copyOf, isOffline, loadOffline, useOffline } from '@/streaming/downloads'
import * as lib from '@/streaming/library'
import { isYouTube } from '@/streaming/source'
import { aboutVideo } from '@/streaming/commands'
import { lastFilm, setLast } from './agent'
import { parseFilm, spell, type FilmAsk } from './ask'
import { freeFilms, key, type Film } from './identify'

const ok = (text: string, chips?: string[]): BrowserReply => ({ text, ok: true, chips }), no = (text: string): BrowserReply => ({ text, ok: false })
const act = async (name: string, query: string): Promise<BrowserReply> => { const { exec } = await import('@/agent/dialogue'), r = await exec(name, { query }); return { text: r.text, ok: r.ok !== false, chips: r.chips } }
async function find(ask: FilmAsk): Promise<BrowserReply> {
  if (lockedOf(['browser']).length) return no('The browser is locked. Unlock it first.')
  if (lockedOf(['streaming']).length) return no('Streaming is locked. Unlock it first.')
  const g = assistantMayUse('research'); if (!g.ok) return no(`${g.who} isn’t allowed to use ${g.need}. Switch to Bobo first.`)
  if (!navigator.onLine) return no('You’re offline. Finding a film needs the internet.')
  if (canLive() && !await connect()) await turnOn()
  return runBrowser(spell(ask), { film: ask })
}
/** The film meant by "2", "the first one", "1968" or part of its line. */
function chosen(text: string, l: Film[]): Film | undefined {
  const t = key(text), n = /^(?:the )?(?:(\d)|(first|second|third|fourth|fifth|last))(?: one| film| movie)?$/.exec(t), at = n ? (n[1] ? Number(n[1]) : n[2] === 'last' ? l.length : ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(n[2]) + 1) : 0
  if (at) return l[at - 1]
  const year = /\b((?:18|19|20)\d\d)\b/.exec(t)?.[1], hit = l.filter((f) => (year ? String(f.year) === year : t.length > 3 && [f.director, ...f.languages, ...f.cast].some((x) => x && (key(x) === t || key(x).split(' ').includes(t.replace(/^the | one$| version$/g, ''))))))
  return hit.length === 1 ? hit[0] : undefined
}
async function progress(): Promise<BrowserReply> {
  await loadOffline(); const all = useOffline.getState().list, l = all.filter((r) => busy(r) || r.status === 'paused'), r = l[0] ?? (lastFilm()?.video ? copyOf(lastFilm()!.video!) : undefined); await go('/streaming?tab=downloads')
  if (!r) return ok('Nothing is downloading right now.')
  const line = (x: typeof r) => { const s = useOffline.getState().live[x.id]; return `“${x.title}”: ${x.status === 'completed' ? `finished, ${bytes(x.size)}` : `${bytes(arrived(x))}${x.size ? ` of ${bytes(x.size)} (${Math.floor(arrived(x) / x.size * 100)}%)` : ''}${x.status === 'paused' ? ', paused' : x.status === 'checking' ? ', being checked' : x.status === 'failed' || x.status === 'nospace' ? `. ${x.error}` : s?.speed ? `, ${bytes(s.speed)} a second` : ''}`}` }
  return ok((l.length ? l : [r]).slice(0, 5).map(line).join('\n'))
}

export async function filmFlow(text: string): Promise<BrowserReply | null> {
  const last = lastFilm()
  if (last?.choose && !isRunning()) { const f = chosen(text, last.choose); last.choose = undefined; if (f) return find({ ...last.ask, id: f.id, title: f.title, year: f.year }) }
  const on = useApp.getState().settings.streamingEnabled
  if (last?.video && !aboutVideo() && on && /^(?:please )?(?:save|send|upload|put|add) (?:it|this|that|the)(?: (?:movie|film|video))? (?:to|in|into) (?:my |the )?cloud[.!]?$/i.test(text.trim())) {
    const v = await lib.getVideo(last.video); if (!v) return null
    if (!isOffline(v.id)) return no(`“${v.title}” isn’t fully downloaded yet. Ask me again when it is.`)
    return act('saveStreamingVideoToCloud', v.title)
  }
  const w = parseFilm(text, !!last); if (!w) return null
  if (!on) return w.kind === 'progress' ? null : no('Streaming is switched off. Turn it on in Settings → Modules, then ask me again.')
  if (w.kind === 'progress') return progress()
  if (w.kind === 'list') {
    let l: Awaited<ReturnType<typeof freeFilms>>; try { l = await freeFilms(w.language, new AbortController().signal) } catch { return no('The film database did not answer. Please try again in a moment.') }
    const name = w.language ? `${w.language[0].toUpperCase()}${w.language.slice(1)} ` : ''; if (!l.length) return ok(`The film database lists no ${name}films that are free to download. Newer cinema films almost never are; streaming services offer them with their own offline download.`)
    return ok(`These ${name}films are recorded as free to keep, with a copy online:\n${l.slice(0, 12).map((f, i) => `${i + 1}. ${f.title}${f.year ? ` (${f.year})` : ''} · ${f.rights}`).join('\n')}\nTell me which one, and I will check its page before downloading.`, l.slice(0, 4).map((f) => `Download ${f.title}${f.year ? ` ${f.year}` : ''} movie`))
  }
  if (isRunning()) return no('I am in the middle of something. Say “stop” to cancel it, or wait for it to finish.')
  if (w.kind === 'more') return find({ ...last!.ask, ...(last!.film?.id ? { id: last!.film.id } : {}), official: undefined, skip: undefined, ...w.change, ...(w.another ? { skip: last!.seen } : {}) })
  // one of the person's own videos of that name is simply downloaded, as before
  const own = lib.searchLibrary(await lib.listVideos(), await lib.listCollections(), w.ask.title).filter((v) => !isYouTube(v) && key(v.title) === key(w.ask.title)); if (own.length === 1 && !w.ask.quality && !own[0].origin) return act('downloadStreamingVideo', own[0].title)
  setLast(null); return find(w.ask)
}
