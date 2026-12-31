/**
 * Playlists built from real information: film soundtracks, composers, singers. "Identified" (a song exists) and
 * "playable" (Hobbay has a source for it) are kept apart, and nothing is added to a playlist that can't be played.
 */
import type { Playlist, SoundtrackEntry, Track } from '@/db/types'
import { withArtwork } from './artwork'
import { collectionId } from './catalogue'
import { useApp } from '@/store/app'
import type { MusicVideo } from '@/streaming/search'
import { canDiscover, findBatch } from './discover'
import * as lib from './library'
import { score, titleHas } from './match'
import type { Mode } from './mood'
import { findArtist, type Role } from './request'
import { norm, soundtrackOf, type Film } from './soundtrack'

export const webFetch = () => !!useApp.getState().settings.agentAutoFetch
const OFF = 'Web Fetch is off, so I only used what is already on this device.'
const squash = (s: string) => norm(s).replace(/ /g, '')
const hay = (t: Track) => norm(`${t.title} ${t.album ?? ''} ${(t.tags ?? []).join(' ')}`)
const has = (text: string, phrase: string) => ` ${text} `.includes(` ${norm(phrase)} `)
const nameRe = (name: string) => findArtist(name)?.re ?? new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'i')
const names = (s?: string) => (s ?? '').split(/,|&| and |\//).map((x) => x.trim()).filter((x) => x.length > 2)

/** A saved song counts as this soundtrack song only if the name matches and something ties it to the film or its people. */
export function matchLocal(tracks: Track[], song: { title: string; singers?: string }, film: string, composer?: string): Track | undefined {
  const want = squash(song.title)
  if (!want) return undefined
  const people = [...names(composer), ...names(song.singers)]
  return tracks.find((t) => {
    if (t.blocked || !titleHas(t.title, song.title, film, people.join(', '))) return false
    if (has(hay(t), film)) return true
    const who = `${t.artist ?? ''} ${t.composer ?? ''}`
    return people.some((p) => nameRe(p).test(who))
  })
}

export const missingOf = (p: Playlist): SoundtrackEntry[] => (p.expected ?? []).filter((e) => !e.trackId || !p.trackIds.includes(e.trackId))
export const declinedKey = (p: Playlist) => missingOf(p).map((e) => e.title).join('|')
export function summary(p: Playlist) {
  if (!p.expected) return `${p.trackIds.length} song${p.trackIds.length === 1 ? '' : 's'}`
  const missing = missingOf(p).length
  return `${p.expected.length} soundtrack tracks identified, ${p.expected.length - missing} available to play${missing ? `, ${missing} not available` : ''}`
}

/** Soundtrack order first, anything you added yourself after it. */
function ordered(expected: SoundtrackEntry[], ids: string[]) {
  const first = expected.map((e) => e.trackId).filter((x): x is string => !!x && ids.includes(x))
  return [...new Set([...first, ...ids])]
}

/** Creates or refreshes the playlist for a film. Only songs already saved on this device go in; the rest are listed. */
export async function soundtrackPlaylist(film: Film): Promise<Playlist | null> {
  const found = await soundtrackOf(film)
  if (!found.songs.length) return null
  const [tracks, lists] = await Promise.all([lib.listTracks(), lib.listPlaylists()])
  const old = lists.find((p) => p.wiki === film.page)
  const expected: SoundtrackEntry[] = found.songs.map((s) => {
    const before = old?.expected?.find((e) => squash(e.title) === squash(s.title))?.trackId
    const trackId = before && tracks.some((t) => t.id === before) ? before : matchLocal(tracks, s, film.title, found.composer)?.id
    return { ...s, ...(trackId ? { trackId } : {}) }
  })
  // songs you removed stay removed; newly matched local ones are added only when the playlist is first made
  const ids = old ? old.trackIds.filter((id) => tracks.some((t) => t.id === id)) : expected.map((e) => e.trackId).filter((x): x is string => !!x)
  const now = Date.now()
  const language = old?.language ?? film.language ?? /\b(tamil|hindi|telugu|malayalam|english)\b/i.exec(film.description)?.[1].toLowerCase()
  const p: Playlist = {
    ...(old ?? { id: collectionId('movie', film.page), favourite: false, createdAt: now, name: `${film.title} – Original Soundtrack` }),
    kind: 'movie', entity: film.title, wiki: film.page, expected, trackIds: ordered(expected, ids), updatedAt: now,
    description: old?.description ?? [film.year, found.composer && `Music: ${found.composer}`].filter(Boolean).join(' · '),
    composer: found.composer, sourceUrl: found.url,
    // its songs are checked against the film's own language, not the one you usually listen to
    ...(language ? { language } : {}),
  }
  await lib.putPlaylist(p)
  return withArtwork(p)
}

/** One save per video, so a song found twice never appears twice. */
export async function keepTrack(t: Track, extra: Partial<Track>): Promise<Track> {
  const saved = (await lib.listTracks()).find((x) => x.ytVideoId && x.ytVideoId === t.ytVideoId)
  const out: Track = saved ? { ...saved, composer: saved.composer ?? extra.composer, album: saved.album ?? extra.album, lyricist: saved.lyricist ?? extra.lyricist, language: saved.language ?? extra.language } : { ...t, ...extra, discovered: undefined }
  await lib.putTrack(out)
  return out
}

/** Whether an upload is verifiably this song from this film, and may be played here. */
export function isThatSong(v: MusicVideo, song: string, film: string, language: string = useApp.getState().settings.musicLanguage ?? 'tamil', who: { composer?: string; singers?: string } = {}) {
  return score(v, { title: song, film, language, ...who }).verdict === 'ok'
}

export async function declineMissing(id: string) {
  const p = await lib.getPlaylist(id)
  if (p) await lib.putPlaylist({ ...p, declined: declinedKey(p) })
}

/** Is this saved song by the artist in that role? A singer on a song is not its composer. */
export function creditedTo(t: Track, artist: string, role: Role) {
  const re = nameRe(artist)
  if (role === 'composer') return t.composer ? re.test(t.composer) : findArtist(artist)?.role === 'composer' && re.test(t.artist ?? '')
  return re.test(t.artist ?? '')
}

/** How many one request searches for (YouTube quota). Not a cap on the playlist: asking for more adds the next batch. */
const BATCH = 20
/** Creates the artist's playlist, or appends new songs to it. Never removes or repeats one. */
export async function artistPlaylist(artist: string, role: Role, o: { more?: boolean; era?: 'old' | 'latest'; mode?: Mode; into?: string } = {}): Promise<{ playlist: Playlist | null; added: number; reason?: string }> {
  const [tracks, lists] = await Promise.all([lib.listTracks(), lib.listPlaylists()])
  const old = o.into ? lists.find((p) => p.id === o.into) : lists.find((p) => (p.kind === 'composer' || p.kind === 'singer') && squash(p.entity ?? '') === squash(artist))
  const have = (old?.trackIds ?? []).map((id) => tracks.find((t) => t.id === id)).filter((t): t is Track => !!t)
  const taken = new Set(have.map((t) => t.id))
  const picked: Track[] = !o.era && !o.mode ? tracks.filter((t) => !t.blocked && !taken.has(t.id) && creditedTo(t, artist, role)).sort((a, b) => b.playCount - a.playCount) : []
  let reason: string | undefined
  if ((!old || o.more) && picked.length < BATCH) {
    if (!webFetch()) reason = OFF
    else if (!canDiscover()) reason = 'To find more, add your YouTube key in Settings → Modules and be online.'
    else try {
      const want = { artist, role, ...(o.mode ? { mode: o.mode } : {}), ...(o.era ? { era: o.era } : {}) }
      const start = o.more && o.era === 'old' ? 1 : 0
      for (let round = start; round < 3 && picked.length < BATCH; round++) {
        const batch = await findBatch(want, round, [...have, ...picked])
        for (const t of batch.tracks) { if (picked.length >= BATCH) break; picked.push(await keepTrack(t, role === 'composer' ? { composer: artist } : { artist })) }
      }
    } catch (e) { reason = e instanceof Error ? e.message : 'The search stopped.' }
  }
  if (!picked.length && !old) return { playlist: null, added: 0, reason }
  const now = Date.now()
  const fresh = (old ? (await lib.getPlaylist(old.id)) ?? old : undefined)
  const p: Playlist = {
    ...(fresh ?? { id: collectionId(role, artist), favourite: false, createdAt: now, name: `${artist} Collection`, trackIds: [], kind: role, entity: artist, description: role === 'composer' ? `Songs composed by ${artist}` : `Songs sung by ${artist}` }),
    updatedAt: now,
    trackIds: [...new Set([...(fresh?.trackIds ?? []), ...picked.map((t) => t.id)])],
  }
  await lib.putPlaylist(p)
  return { playlist: await withArtwork(p), added: p.trackIds.length - have.length, reason }
}

export { withArtwork }
