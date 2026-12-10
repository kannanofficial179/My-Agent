/**
 * Is this upload really that soundtrack song? Whole words only ("Hey" is not in "They"), tolerant of the usual Tamil
 * spelling differences ("Porandha" / "Porantha"), and scored on title, film, composer, singer and channel.
 */
import type { MusicVideo } from '@/streaming/search'
import { isSong } from './discover'
import { norm } from './soundtrack'

export interface Wanted { title: string; film: string; composer?: string; singers?: string; language?: string }
/** `embed`: the right song, but its owner doesn't allow playing it here. `weak`: the name fits, the film isn't confirmed. */
export interface Match { verdict: 'ok' | 'embed' | 'weak' | 'no'; score: number }
export const THRESHOLD = 70

const sound = (w: string) => w
  .replace(/zh/g, 'l').replace(/([tdkgpbcs])h/g, '$1').replace(/d/g, 't').replace(/g/g, 'k').replace(/b/g, 'p')
  .replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/(\p{L})\1+/gu, '$1').replace(/^y(?=[ae])/, '')
const words = (s: string) => norm(s).split(' ').filter(Boolean).map(sound)
const NOISE = new Set(words('official full video song songs lyric lyrics lyrical audio hd uhd 4k 1080p tamil telugu hindi malayalam movie film super hit new original soundtrack ost the from with feat ft music musical exclusive remastered'))
const people = (s?: string) => (s ?? '').split(/,|&| and |\//).map((x) => x.trim()).filter((x) => x.length > 2)

/** Where `phrase` sits in `list` as whole words (also when written as one word, or one word as several), else null. */
function find(list: string[], phrase: string[]): [number, number] | null {
  const want = phrase.join('')
  if (!want) return null
  for (let i = 0; i < list.length; i++) {
    let got = ''
    for (let j = i; j < list.length && got.length < want.length; j++) { got += list[j]; if (got === want) return [i, j + 1] }
  }
  return null
}

/** The song's name stands on its own in this title — not as part of a longer name. */
export function titleHas(title: string, song: string, film: string, credits = ''): boolean {
  const want = words(song.replace(/\([^)]*\)/g, ' ')); const key = want.join('')
  if (!key) return false
  // a long name is distinctive enough anywhere in the title
  if ((want.length >= 3 || key.length >= 12) && find(words(title), want)) return true
  const filmWords = words(film); const names = new Set(words(credits))
  return title.split(/[|\-–—:()[\]{}"“”,/•·~#]+|\bfrom\b/i).some((part) => {
    const w = words(part)
    if (w.join('') === key) return true
    const cut = new Array<boolean>(w.length).fill(false)
    const at = key.includes(filmWords.join('')) ? null : find(w, filmWords)
    if (at) for (let i = at[0]; i < at[1]; i++) cut[i] = true
    w.forEach((x, i) => { if (!want.includes(x) && (NOISE.has(x) || names.has(x))) cut[i] = true })
    let chunk = ''
    return [...w, ''].some((x, i) => { if (i === w.length || cut[i]) { const done = chunk; chunk = ''; return done === key } chunk += x; return false })
  })
}

const VERSIONS = /\b(remix|cover|karaoke|instrumental|bgm|background score|theme|dialogue|reprise|unplugged|8d|slowed|reverb|lofi|lo fi|mashup|dj|ringtone|status|female version|male version|international)\b/g
const OTHER = ['tamil', 'telugu', 'hindi', 'malayalam', 'kannada']
const OFFICIAL = /\b(think music|sony music|saregama|t series|divo|aditya music|muzik ?247|wunderbar|lahari|star music|five star|ayngaran|official)\b/

export function score(v: MusicVideo, w: Wanted): Match {
  const no: Match = { verdict: 'no', score: 0 }
  if (!isSong({ ...v, embeddable: true })) return no
  const title = norm(v.title)
  const said = OTHER.filter((l) => ` ${title} `.includes(` ${l} `))
  if (said.length && !said.includes(w.language ?? 'tamil')) return no
  if ((title.match(VERSIONS) ?? []).some((x) => !norm(w.title).includes(x))) return no
  const credits = `${w.composer ?? ''}, ${w.singers ?? ''}`
  if (!titleHas(v.title, w.title, w.film, credits)) return no

  const film = words(w.film)
  const around = words(`${v.tags.join(' ')} ${v.description.slice(0, 800)}`)
  const all = [...words(v.title), ...words(v.channel), ...around]
  const named = (list?: string) => people(list).some((p) => find(all, words(p)))
  const filmScore = find(words(v.title), film) ? 25 : find(around, film) ? 15 : 0
  const total = 50 + filmScore + (named(w.composer) ? 10 : 0) + (named(w.singers) ? 10 : 0) + (OFFICIAL.test(norm(v.channel)) ? 5 : 0)
  if (!filmScore || total < THRESHOLD) return { verdict: 'weak', score: total }
  return { verdict: v.embeddable ? 'ok' : 'embed', score: total }
}

/** The best upload for a song, and what went wrong if there is none. */
export function pick(videos: MusicVideo[], w: Wanted): { video?: MusicVideo; verdict: Match['verdict'] } {
  const rank = { ok: 3, embed: 2, weak: 1, no: 0 }
  const best = videos.map((video) => ({ video, ...score(video, w) })).sort((a, b) => rank[b.verdict] - rank[a.verdict] || b.score - a.score)[0]
  return !best ? { verdict: 'no' } : { verdict: best.verdict, ...(best.verdict === 'ok' ? { video: best.video } : {}) }
}
