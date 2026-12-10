/**
 * Playlists built from real information: film soundtracks, composers, singers. "Identified" (a song exists) and
 * "playable" (Hobbay has a source for it) are kept apart, and nothing is added to a playlist that can't be played.
 */
import type { Playlist, SoundtrackEntry, Track } from '@/db/types'
import { collectionId } from './catalogue'
import { useApp } from '@/store/app'
import { musicVideos, type MusicVideo } from '@/streaming/search'
import { canDiscover, findBatch, isSong, toTrack } from './discover'
import * as lib from './library'
import type { Mode } from './mood'
import { findArtist, type Role } from './request'
import { freeImage, norm, soundtrackOf, wikiUrl, type Film } from './soundtrack'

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
    if (t.blocked || !squash(t.title).includes(want)) return false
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
  const p: Playlist = {
    ...(old ?? { id: collectionId('movie', film.page), favourite: false, createdAt: now, name: `${film.title} – Original Soundtrack` }),
    kind: 'movie', entity: film.title, wiki: film.page, expected, trackIds: ordered(expected, ids), updatedAt: now,
    description: old?.description ?? [film.year, found.composer && `Music: ${found.composer}`].filter(Boolean).join(' · '),
    composer: found.composer, sourceUrl: found.url,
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

const LANGUAGES = ['tamil', 'telugu', 'hindi', 'malayalam', 'kannada']
/** The uploaded video must carry the song's name AND the film's name, and not call itself another language's version. */
export function isThatSong(v: MusicVideo, song: string, film: string, language: string = useApp.getState().settings.musicLanguage ?? 'tamil') {
  const said = LANGUAGES.filter((l) => has(norm(v.title), l))
  if (said.length && !said.includes(language)) return false
  return isSong(v) && squash(v.title).includes(squash(song)) && has(norm(`${v.title} ${v.tags.join(' ')} ${v.description.slice(0, 800)}`), film)
}

export interface Filled { playlist: Playlist; added: string[]; notFound: string[]; reason?: string }
/** Looks for the missing songs (call only after the person said yes). Stops cleanly on quota or network trouble. */
export async function addMissing(id: string): Promise<Filled | null> {
  const p = await lib.getPlaylist(id)
  if (!p?.expected) return null
  const added: string[] = []; const notFound: string[] = []; let reason: string | undefined
  const found = new Map<string, string>()
  for (const e of missingOf(p)) {
    try {
      const tracks = await lib.listTracks()
      let t = (e.trackId ? tracks.find((x) => x.id === e.trackId) : undefined) ?? matchLocal(tracks, e, p.entity!, p.composer)
      if (!t && !reason) {
        if (!webFetch()) reason = OFF
        else if (!canDiscover()) reason = 'Searching needs your YouTube key (Settings → Modules) and an internet connection.'
        else {
          const v = (await musicVideos(`${e.title} ${p.entity} song`)).find((x) => isThatSong(x, e.title, p.entity!))
          if (v) t = await keepTrack(toTrack(v, {}), { title: v.title.slice(0, 160), album: p.entity, composer: p.composer, artist: e.singers ?? p.composer })
        }
      }
      if (t) { found.set(e.title, t.id); added.push(e.title) } else notFound.push(e.title)
    } catch (err) { reason = err instanceof Error ? err.message : 'The search stopped.'; notFound.push(e.title) }
  }
  // re-read: the playlist may have been edited while we were searching
  const now = (await lib.getPlaylist(id)) ?? p
  const expected = now.expected!.map((e) => (found.has(e.title) ? { ...e, trackId: found.get(e.title) } : e))
  const next: Playlist = { ...now, expected, trackIds: ordered(expected, [...now.trackIds, ...found.values()]), declined: undefined, updatedAt: Date.now() }
  await lib.putPlaylist(next)
  return { playlist: await withArtwork(next), added, notFound, reason }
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

/**
 * Artwork once, then kept: a freely licensed Wikimedia picture with its credit, else the first song's own thumbnail.
 * Failing is fine — the app draws a plain cover.
 */
export async function withArtwork(p: Playlist): Promise<Playlist> {
  if (p.art && p.art.license) return p
  if (!webFetch() || useApp.getState().settings.musicArtwork === false) return p
  let art = null
  const page = p.wiki ?? (p.kind === 'composer' || p.kind === 'singer' ? p.entity : undefined)
  const due = !!page && Date.now() - (p.artAt ?? 0) > 30 * 86400_000
  let asked = false
  try { if (due) { art = await freeImage(page!); asked = true } } catch { /* offline or no article */ }
  if (!art && !p.art) {
    const first = p.trackIds.length ? await lib.getTrack(p.trackIds[0]) : undefined
    if (first?.ytVideoId) art = { url: `https://i.ytimg.com/vi/${first.ytVideoId}/mqdefault.jpg`, source: first.url ?? wikiUrl(p.entity ?? '') }
  }
  if (!art && !asked) return p
  const out = { ...((await lib.getPlaylist(p.id)) ?? p), ...(art ? { art } : {}), ...(asked ? { artAt: Date.now() } : {}) }
  await lib.putPlaylist(out)
  return out
}
