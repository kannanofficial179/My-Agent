/**
 * One search for all of Music: songs, singers, composers, albums, film soundtracks, playlists, moods and languages.
 * Everything here is read from what Hobbay really has (the saved library, its playlists and the song lists those playlists
 * were built from). Nothing is invented. Songs only *named* on a soundtrack but with nothing to play stay "metadata only";
 * songs found online stay "discovered" until the user adds one; they play without being added. The Music page and Bobo both call `searchLibrary`.
 */
import type { Playlist, SoundtrackEntry, Track } from '@/db/types'
import { distance } from '@/agent/nlp/fuzzy'
import { GENRES, findArtist, langIn, moodIn, type Role } from './request'
import { classifyTrack, trackLanguage, LANGS, MODES, type Lang, type Mode } from './mood'
import { queryWords, soundKey, words, wordFit, findSongs } from './search'

export type Availability = 'playable' | 'discovered' | 'metadata'
export type Entity = 'song' | 'artist' | 'album' | 'soundtrack' | 'playlist'

export interface Person { id: string; name: string; roles: Role[]; songs: Track[]; lists: Playlist[]; albums: string[]; listed: SoundtrackEntry[]; related: string[]; known: boolean; score: number }
export interface SongHit { id: string; title: string; artist?: string; album?: string; track?: Track; availability: Availability; videoId?: string; why?: string; score: number }
export interface AlbumHit { id: string; name: string; artist?: string; tracks: Track[]; score: number }
export interface Intent { raw: string; terms: string[]; mood?: Mode; language?: Lang; genre?: string; wantAlbums: boolean; wantSongs: boolean; wantMovie: boolean; wantPlaylists: boolean; known?: { name: string; role: Role }; kind: 'empty' | 'name' | 'browse' }
export type TopResult = { type: 'artist'; artist: Person } | { type: 'song'; song: SongHit } | { type: 'album'; album: AlbumHit } | { type: 'soundtrack'; playlist: Playlist } | { type: 'playlist'; playlist: Playlist }
export interface Results {
  query: string; intent: Intent; top?: TopResult
  artists: Person[]; songs: SongHit[]; albums: AlbumHit[]; soundtracks: Playlist[]; playlists: Playlist[]
  /** Songs the library has no file or link for, named by a soundtrack or found online. */
  more: SongHit[]
  total: number
}

const TAMIL: [RegExp, string][] = [
  [/அனிருத்/g, 'anirudh'], [/ஹாரிஸ்\s*ஜெயராஜ்/g, 'harris jayaraj'], [/யுவன்(\s*ஷங்கர்\s*ராஜா)?/g, 'yuvan shankar raja'], [/இளையராஜா/g, 'ilaiyaraaja'],
  [/(ஏ\.?\s*ஆர்\.?\s*)?(ரஹ்மான்|ரகுமான்)/g, 'a r rahman'], [/ஸ்ரேயா\s*கோஷல்/g, 'shreya ghoshal'], [/சித்\s*ஸ்ரீராம்/g, 'sid sriram'],
  [/பாடல்கள்|பாடல்|பாட்டு|பாடல்/g, 'songs'], [/சோகம்|சோக/g, 'sad'], [/காதல்/g, 'romantic'], [/மெலடி/g, 'melody'], [/தமிழ்/g, 'tamil'], [/இந்தி/g, 'hindi'], [/திரைப்படம்/g, 'movie'],
]
const WORKS = /\b(songs?|tracks?|music|hits|paatu|paattu|pattu|padal|padalgal|paatugal)\b/
/** Ways people ask for a mood that don't contain the mood's own name. */
const MOOD_ALSO: [Mode, RegExp][] = [
  ['sad', /\b(kaa?dh?al\s*tholvi|love failure|tholvi|break ?up|heart ?(break|broken)|emotional|crying|kanneer|dard|bewafa|pirivu)\b/g],
  ['workout', /\bgym\b/g], ['devotional', /\b(god|saa?mi)(?=\s+(songs?|paa?t+u|padal))/g],
  ['nostalgia', /\bold(?=(\s+(tamil|hindi|telugu|malayalam|english))?\s+(songs?|hits|music|melod\w+|paa?t+u|padal))/g],
  ['romantic', /\b(kaadhal|ishq|pyaar)\b/g], ['travel', /\b(travel|road ?trip|long drive|journey)\b/g],
  ['nostalgia', /\b(old is gold|evergreen|retro|[6-9]0s)\b/g], ['focus', /\b(study|focus)\b/g], ['workout', /\b(running|exercise)\b/g],
]
/** "songs", "all songs", "latest songs": the whole library is the answer. */
const EVERYTHING = /^(?:(all|latest|new|recent|trending|top|best|my)\s+)*(songs?|music|hits|paatu|paattu|pattu|padal)$/
/** Words around a mood, language or artist that don't name anything: "feeling sad", "top tamil songs", "anirudh hits". */
const CHATTER = /\b(hits?|best|top|latest|new|trending|popular|feeling|feel|i|am|im|play|something|for|mood|vibes?|listen|to|want)\b/g
const GENRE_RE = new RegExp(`\\b(${GENRES.join('|')})\\b`)
const MOODISH = /\b(mass|massu|melody|melodies|romantic|romance|love|sad|soga|sogam|relax(?:ing)?|calm|chill|kuthu|folk|devotional|motivat\w+|party|dance|workout|instrumental|happy|feel ?good|sleep|lullaby|tamil|hindi|telugu|malayalam|english)\b/g
export const normalizeQuery = (q: string) => TAMIL.reduce((s, [re, to]) => s.replace(re, ` ${to} `), q.normalize('NFC')).replace(/[’‘]/g, "'").replace(/(?<=\s)u(?=\s|$)/gi, 'you').replace(/\s+/g, ' ').trim()

export function parseIntent(raw: string): Intent {
  const q = normalizeQuery(raw); const lower = q.toLowerCase()
  const empty: Intent = { raw, terms: [], wantAlbums: false, wantSongs: false, wantMovie: false, wantPlaylists: false, kind: 'empty' }
  if (!lower) return empty
  const known = findArtist(lower)
  // "love failure" is sad, not romantic, so these phrases are read before the single words
  const mood = MOOD_ALSO.find(([, re]) => lower.search(re) >= 0)?.[0] ?? moodIn(lower); const language = langIn(lower); const genre = GENRE_RE.exec(lower)?.[1]
  const wantAlbums = /\b(albums?|collections?)\b/.test(lower); const wantMovie = /\b(movies?|films?|soundtracks?|ost|padam)\b/.test(lower); const wantPlaylists = /\bplaylists?\b/.test(lower)
  let rest = lower
  if (known) rest = rest.replace(known.re, ' ')
  for (const [, re] of MOOD_ALSO) rest = rest.replace(re, ' ')
  rest = rest.replace(MOODISH, ' ').replace(GENRE_RE, ' ').replace(/\b(albums?|collections?|playlists?|soundtracks?|ost)\b/g, ' ')
  // only next to a mood, language or artist: on their own these can be a song's name ("New York Nagaram")
  if (mood || language || genre || known) rest = rest.replace(CHATTER, ' ')
  const terms = queryWords(rest)
  const hasKnown = !!known
  return { raw, terms, mood, language, genre, wantAlbums, wantSongs: WORKS.test(lower), wantMovie, wantPlaylists, ...(known ? { known: { name: known.name, role: known.role } } : {}), kind: EVERYTHING.test(lower) ? 'browse' : terms.length || hasKnown ? 'name' : mood || language || genre ? 'browse' : 'empty' }
}

// ------------------------------------------------------------------ people
const SPLIT = /\s*(?:,|&|;|\/|\band\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bx\b)\s*/i
const personKey = (name: string) => words(name).map(soundKey).join('')
const splitNames = (s?: string) => (s ?? '').split(SPLIT).map((x) => x.trim()).filter((x) => x.length > 1)

interface Build { names: Map<string, string>; singer: Map<string, Track[]>; composer: Map<string, Track[]>; lists: Map<string, Playlist[]>; listed: Map<string, SoundtrackEntry[]> }
const push = <T,>(m: Map<string, T[]>, k: string, v: T) => { const a = m.get(k); if (a) { if (!a.includes(v)) a.push(v) } else m.set(k, [v]) }

function gather(tracks: Track[], playlists: Playlist[]): Build {
  const b: Build = { names: new Map(), singer: new Map(), composer: new Map(), lists: new Map(), listed: new Map() }
  const see = (name: string) => { const k = personKey(name); if (k && !b.names.has(k)) b.names.set(k, name); return k }
  for (const t of tracks) {
    for (const n of splitNames(t.artist)) { const k = see(n); if (k) push(b.singer, k, t) }
    for (const n of splitNames(t.composer)) { const k = see(n); if (k) push(b.composer, k, t) }
  }
  for (const p of playlists) {
    for (const n of splitNames(p.composer)) { const k = see(n); if (k) push(b.lists, k, p) }
    if (p.entity && (p.kind === 'composer' || p.kind === 'singer')) { const k = see(p.entity); if (k) push(b.lists, k, p) }
    for (const e of p.expected ?? []) {
      for (const n of splitNames(e.singers)) { const k = see(n); if (k) { push(b.listed, k, { ...e, movie: e.movie ?? p.entity ?? p.name }); push(b.lists, k, p) } }
      for (const n of splitNames(e.composer ?? p.composer)) { const k = see(n); if (k) push(b.listed, k, { ...e, movie: e.movie ?? p.entity ?? p.name }) }
    }
  }
  return b
}

/** How well a name answers the typed words: 100 = the same name, less when only part of it was typed. 0 = no. */
export function nameFit(typed: string[], name: string): number {
  if (!typed.length) return 0
  const have = words(name).map(soundKey)
  if (!have.length) return 0
  const fits = typed.map((w) => Math.max(0, ...have.map((h) => wordFit(w, h))))
  if (fits.some((f) => f === 0)) return 0
  const quality = fits.reduce((a, c) => a + c, 0) / fits.length
  const coverage = Math.min(1, typed.length / have.length)
  return Math.round(100 * quality * (0.7 + 0.3 * coverage))
}

function peopleFor(intent: Intent, tracks: Track[], playlists: Playlist[]): Person[] {
  const b = gather(tracks, playlists)
  const typed = intent.terms
  const out: Person[] = []
  const seen = new Set<string>()
  for (const [k, name] of b.names) {
    let s = nameFit(typed, name)
    const alias = intent.known && findArtist(name)?.name === intent.known.name
    if (alias && !typed.length) s = 100
    else if (alias) s = Math.max(s, nameFit(typed, name))
    if (!s) continue
    seen.add(k)
    out.push(person(k, name, b, tracks, s, alias ? intent.known!.role : undefined))
  }
  // A well-known artist with nothing saved is still answered as an artist, with no songs claimed.
  if (intent.known && !out.some((p) => findArtist(p.name)?.name === intent.known!.name) && (!typed.length || nameFit(typed, intent.known.name))) {
    out.push({ id: `artist-${personKey(intent.known.name)}`, name: intent.known.name, roles: [intent.known.role], songs: [], lists: [], albums: [], listed: [], related: [], known: true, score: 90 })
  }
  return out.sort((a, c) => c.score - a.score || (c.songs.length + c.listed.length) - (a.songs.length + a.listed.length))
}

function person(k: string, name: string, b: Build, all: Track[], score: number, knownRole?: Role): Person {
  const sung = b.singer.get(k) ?? []; const composed = b.composer.get(k) ?? []
  const roles: Role[] = []
  if (sung.length || b.listed.get(k)?.some((e) => splitNames(e.singers).some((n) => personKey(n) === k))) roles.push('singer')
  if (composed.length || b.lists.get(k)?.some((p) => (p.kind === 'composer' && !!p.entity && personKey(p.entity) === k) || splitNames(p.composer).some((n) => personKey(n) === k))) roles.push('composer')
  if (knownRole && !roles.includes(knownRole)) roles.push(knownRole)
  const songs = [...new Map([...composed, ...sung].map((t) => [t.id, t])).values()].sort((a, c) => (c.playCount ?? 0) - (a.playCount ?? 0) || c.addedAt - a.addedAt)
  const albums = [...new Set(songs.map((t) => t.album).filter((x): x is string => !!x))]
  const ids = new Set(songs.map((t) => t.id))
  // related = the other credited people on this person's own songs (verified: they are in the saved credits)
  const related = new Map<string, number>()
  for (const t of all) if (ids.has(t.id)) for (const n of [...splitNames(t.artist), ...splitNames(t.composer)]) { const rk = personKey(n); if (rk && rk !== k) related.set(rk, (related.get(rk) ?? 0) + 1) }
  return { id: `artist-${k}`, name: b.names.get(k) ?? name, roles, songs, lists: b.lists.get(k) ?? [], albums, listed: b.listed.get(k) ?? [], related: [...related].sort((a, c) => c[1] - a[1]).slice(0, 6).map(([rk]) => b.names.get(rk) ?? rk), known: !!findArtist(name), score }
}

// ------------------------------------------------------------------ the search
const songKey = (t: { title: string; artist?: string }) => `${words(t.title).map(soundKey).join('')}|${words(t.artist ?? '').map(soundKey).join('')}`
const hit = (t: Track, score: number, why?: string): SongHit => ({ id: t.id, title: t.title, artist: t.artist, album: t.album, track: t, availability: 'playable', score, why })

/** Songs from one collection's own list that have nothing to play. They are named, never claimed to be playable. */
function listedSongs(playlists: Playlist[], match: (e: SoundtrackEntry, p: Playlist) => number): SongHit[] {
  const out: SongHit[] = []
  for (const p of playlists) for (const e of p.expected ?? []) {
    if (e.trackId) continue
    const s = match(e, p); if (!s) continue
    out.push({ id: `listed-${p.id}-${personKey(e.title)}`, title: e.title, artist: e.singers, album: e.movie ?? p.entity ?? p.name, availability: 'metadata', why: e.reason ?? 'Named on the soundtrack; nothing to play yet.', score: s })
  }
  return out
}

export function searchLibrary(query: string, tracks: Track[], playlists: Playlist[]): Results {
  const intent = parseIntent(query)
  const none: Results = { query, intent, artists: [], songs: [], albums: [], soundtracks: [], playlists: [], more: [], total: 0 }
  if (intent.kind === 'empty') return none
  const usable = tracks
  const typed = intent.terms
  const people = typed.length || intent.known ? peopleFor(intent, usable, playlists).filter((p) => p.score >= 60) : []
  const strong = people.filter((p) => p.score >= 70)

  // songs ------------------------------------------------------------------
  const songs = new Map<string, SongHit>()
  const add = (h: SongHit) => { const cur = songs.get(h.id); if (!cur || h.score > cur.score) songs.set(h.id, h) }
  if (typed.length) {
    for (const m of findSongs(usable, typed.join(' '))) add(hit(m.track, m.score))
    // the whole typed phrase can include a filter word that findSongs would ignore, so also try the raw query
    if (intent.raw.trim() !== typed.join(' ')) for (const m of findSongs(usable, intent.raw)) add(hit(m.track, m.score * 0.9))
  }
  for (const p of strong.slice(0, 3)) for (const t of p.songs) add(hit(t, Math.min(88, 40 + p.score * 0.5), p.roles.includes('composer') && p.roles.length === 1 ? 'composed by' : undefined))
  if (intent.kind === 'browse' || ((intent.mood || intent.language || intent.genre) && !typed.length && !intent.known)) {
    // a mood word can also be part of a song's name ("Emotional"), so titles are still searched
    if (!typed.length && (intent.mood || intent.genre)) for (const m of findSongs(usable, intent.raw)) add(hit(m.track, m.score))
    const near: SongHit[] = []
    for (const t of usable) {
      // a song whose language is unknown is not ruled out; one known to be in another language is
      const lang = intent.language ? trackLanguage(t) : null
      if (lang && lang !== intent.language) continue
      if (intent.language && !lang && !intent.mood && !intent.genre) continue
      if (intent.genre && !new RegExp(`\\b${intent.genre}\\b`, 'i').test(`${t.genre ?? ''} ${(t.tags ?? []).join(' ')} ${t.title}`)) continue
      let why = ''; let s = 50
      if (intent.mood) {
        const f = classifyTrack(t, intent.mood)
        if (f.score <= 0) { if (f.nearOnly) near.push(hit(t, 30, 'close to this mood')); continue }
        s = 50 + Math.min(40, f.score * 4); why = f.why ?? ''
      }
      if (intent.language && !lang) s -= 15
      add(hit(t, s, why))
    }
    // nothing matches the mood itself: offer the nearest moods (melody for sad) instead of an empty page
    if (!songs.size) near.forEach(add)
  } else if (intent.mood || intent.language) {
    // "romantic arijit": narrow the artist's songs by the mood or language that was also typed
    for (const [id, h] of songs) {
      const t = h.track!
      if (intent.language && trackLanguage(t) !== intent.language) songs.delete(id)
      else if (intent.mood && classifyTrack(t, intent.mood).score <= 0) songs.delete(id)
    }
  }
  // the same song saved twice appears once, keeping the better-ranked copy
  const dedup = new Map<string, SongHit>()
  for (const h of [...songs.values()].sort((a, c) => c.score - a.score || (c.track?.playCount ?? 0) - (a.track?.playCount ?? 0))) { const k = songKey(h); if (!dedup.has(k)) dedup.set(k, h) }
  const songList = [...dedup.values()].sort((a, c) => c.score - a.score || (c.track?.playCount ?? 0) - (a.track?.playCount ?? 0) || (c.track?.addedAt ?? 0) - (a.track?.addedAt ?? 0))

  // collections ------------------------------------------------------------
  const lists = playlists.map((p) => {
    const named = typed.length ? nameFit(typed, `${p.name} ${p.entity ?? ''}`) : 0
    const entity = typed.length && p.entity ? nameFit(typed, p.entity) : 0
    let s = Math.max(named, entity)
    const about = strong.find((x) => x.lists.includes(p))
    if (!s && about) s = Math.round(about.score * 0.7)
    if (!s && !typed.length && intent.language && p.language?.toLowerCase() === intent.language) s = 55
    if (!s && !typed.length && intent.mood && MODES[intent.mood].words.test(p.name)) s = 55
    return { p, s }
  }).filter((x) => x.s >= 55)
  const soundtracks = lists.filter((x) => x.p.kind === 'movie').sort((a, c) => c.s - a.s).map((x) => x.p)
  const plain = lists.filter((x) => x.p.kind !== 'movie').sort((a, c) => c.s - a.s).map((x) => x.p)

  // albums: songs saved under one album name
  const byAlbum = new Map<string, Track[]>()
  for (const t of usable) if (t.album) push(byAlbum, personKey(t.album), t)
  const albums: AlbumHit[] = []
  for (const [k, ts] of byAlbum) {
    const name = ts[0].album!
    let s = typed.length ? nameFit(typed, name) : 0
    if (!s) { const owner = strong.find((p) => ts.some((t) => p.songs.includes(t))); if (owner && (intent.wantAlbums || owner.score >= 90)) s = Math.round(owner.score * 0.6) }
    if (s < 55) continue
    // a film already shown as a soundtrack is not also an album
    if (soundtracks.some((p) => personKey(p.entity ?? p.name) === k)) continue
    albums.push({ id: `album-${k}`, name, artist: [...new Set(ts.map((t) => t.artist).filter(Boolean))].slice(0, 2).join(', ') || undefined, tracks: ts, score: s })
  }
  albums.sort((a, c) => c.score - a.score || c.tracks.length - a.tracks.length)

  // songs named on a soundtrack but not playable
  const more = typed.length || strong.length ? listedSongs(playlists, (e, p) => {
    const t = typed.length ? nameFit(typed, e.title) : 0
    const byWho = strong.some((x) => splitNames(e.singers).some((n) => personKey(n) === personKey(x.name)) || splitNames(e.composer ?? p.composer).some((n) => personKey(n) === personKey(x.name)))
    return t >= 70 ? t * 0.8 : byWho ? 40 + strong[0].score * 0.3 : 0
  }).filter((h) => !songList.some((s) => songKey(s) === songKey(h))) : []
  const moreSorted = [...new Map(more.sort((a, c) => c.score - a.score).map((h) => [songKey(h), h])).values()]

  const artists = people.slice(0, 6)
  const res: Results = { query, intent, artists, songs: songList, albums, soundtracks, playlists: plain, more: moreSorted, total: 0 }
  res.top = pickTop(res)
  res.total = artists.length + songList.length + albums.length + soundtracks.length + plain.length + moreSorted.length
  return res
}

/** The single best answer: an exact title or name beats a loose match; a bare artist name opens the artist. */
export function pickTop(r: Results): TopResult | undefined {
  const { intent } = r
  const typed = intent.terms.join(' ')
  const a = r.artists[0]; const s = r.songs[0]; const m = r.soundtracks[0]; const al = r.albums[0]
  const exactSong = s && s.score >= 100 && words(s.title).map(soundKey).join(' ') === typed
  if (exactSong && !(a && a.score >= 100)) return { type: 'song', song: s }
  if (a && a.score >= 75 && !intent.wantMovie) return { type: 'artist', artist: a }
  if (m && (intent.wantMovie || !s || s.score < 90)) return { type: 'soundtrack', playlist: m }
  if (s && s.score >= 60) return { type: 'song', song: s }
  if (al && !intent.wantMovie) return { type: 'album', album: al }
  if (m) return { type: 'soundtrack', playlist: m }
  if (r.playlists[0]) return { type: 'playlist', playlist: r.playlists[0] }
  if (a) return { type: 'artist', artist: a }
  return undefined
}

/** Typing suggestions from the library only (no network): song titles, artists, albums and collection names that begin like the text. */
export function suggest(query: string, tracks: Track[], playlists: Playlist[], limit = 6): string[] {
  const q = words(normalizeQuery(query)).join(' ')
  if (q.length < 2) return []
  const names = new Set<string>()
  for (const t of tracks) { names.add(t.title); for (const n of splitNames(t.artist)) names.add(n); for (const n of splitNames(t.composer)) names.add(n); if (t.album) names.add(t.album) }
  for (const p of playlists) { names.add(p.name); if (p.entity) names.add(p.entity) }
  const scored: [string, number][] = []
  for (const n of names) {
    const w = words(n).join(' '); if (!w || w === q) continue
    const s = w.startsWith(q) ? 3 : w.split(' ').some((x) => x.startsWith(q)) ? 2 : q.length >= 4 && distance(q, w.slice(0, q.length)) <= 1 ? 1 : 0
    if (s) scored.push([n, s * 1000 - n.length])
  }
  return scored.sort((a, b) => b[1] - a[1]).slice(0, limit).map(([n]) => n)
}

// ------------------------------------------------------------------ online (only when Web Fetch is on)
export interface Online { songs: SongHit[]; error?: string }
/**
 * Finds songs online for a request. These are "discovered": the title and channel are real, and pressing one plays it
 * online without adding it to the library. Checked against the song's published details, never padded.
 */
export async function searchOnline(query: string, o: { signal?: AbortSignal; have?: Track[] } = {}): Promise<Online> {
  const { musicVideos } = await import('@/streaming/search')
  const { featuring, fits, isSong, speaks } = await import('./discover')
  const intent = parseIntent(query)
  if (intent.kind === 'empty') return { songs: [] }
  try {
    // YouTube gets the words as typed: `intent.terms` are sound keys for local matching, not real spelling
    const typed = normalizeQuery(query)
    const q = WORKS.test(typed.toLowerCase()) ? typed : `${typed} songs`
    const vids = await musicVideos(q)
    if (o.signal?.aborted) return { songs: [] }
    const have = new Set((o.have ?? []).map((t) => t.ytVideoId).filter(Boolean))
    const wanted = { language: intent.language, mode: intent.mood, artist: intent.known?.name, genre: intent.genre }
    // Like other players, a mood search trusts YouTube's own ranking; only non-songs, other artists and other languages are dropped.
    // Uploads whose details confirm the whole request come first.
    const elsewhere = (v: (typeof vids)[number]) => !!intent.language && !speaks(v, intent.language) && LANGS.some((l) => l !== intent.language && speaks(v, l))
    const kept = vids.filter((v) => isSong(v) && !have.has(v.id) && !elsewhere(v) && (!wanted.artist || featuring(v, wanted.artist)))
    // a film was asked for: uploads that never name it are other films' songs, unless none names it
    const names = (v: (typeof vids)[number]) => { const has = words(`${v.title} ${v.tags.join(' ')} ${v.description}`).map(soundKey); return intent.terms.every((w) => has.some((h) => wordFit(w, h) > 0)) }
    const about = intent.wantMovie && intent.terms.length ? kept.filter(names) : []
    const pool = about.length ? about : kept
    const songs = [...pool.filter((v) => fits(v, wanted)), ...pool.filter((v) => !fits(v, wanted))].map<SongHit>((v, i) => ({ id: `yt-${v.id}`, title: v.title, artist: v.channel, availability: 'discovered', videoId: v.id, score: 40 - i * 0.1, why: 'Found on YouTube. Press it to play it.' }))
    return { songs }
  } catch (e) { return { songs: [], error: e instanceof Error ? e.message : 'The online search failed.' } }
}
