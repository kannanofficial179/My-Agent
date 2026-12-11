/**
 * Changes to "the thing on screen", always by stored id. Each one checks the stored record afterwards, and adding is safe to
 * repeat: a song already there is reported, not added twice.
 */
import { z } from 'zod'
import type { Playlist, Track } from '@/db/types'
import * as c from '@/music/collections'
import * as lib from '@/music/library'
import * as radio from '@/music/discover'
import { fetchMissing, fetchable } from '@/music/missing'
import { usePlayer } from '@/music/player'
import { bestSongs, findSongs, youTubeSearchUrl } from '@/music/search'
import { findFilms } from '@/music/soundtrack'
import { nameKey } from '@/music/catalogue'
import { titleHas } from '@/music/match'
import { patchContext } from '../context'
import { defineAction, fail, ok, type ActionResult } from './types'
import { cut } from './util'

const q = (s: string) => `“${cut(s, 50)}”`
const list = (names: string[], max = 8) => `${names.slice(0, max).map(q).join(', ')}${names.length > max ? ` and ${names.length - max} more` : ''}`
const card = (p: Playlist, lines: string[]) => ({ kind: 'music', title: p.name, lines, link: `/music?tab=playlists&open=${p.id}`, tone: 'ok' as const })
const tracksOf = async (p: Playlist) => (await Promise.all(p.trackIds.map((id) => lib.getTrack(id)))).filter((t): t is Track => !!t)
const GONE = 'That playlist no longer exists.'

/** The conversation now concerns this playlist and these songs. */
const talkAbout = (playlistId: string, ids: string[]) => patchContext({ musicList: { playlistId, at: Date.now() }, ...(ids.length ? { lastAdded: { playlistId, ids, at: Date.now() } } : {}) })

/** Adds in place order (new songs go to the end) and forgets that you had removed them before. */
async function put(playlistId: string, ids: string[]) {
  const p = await lib.getPlaylist(playlistId)
  if (!p) return null
  if (p.removed?.some((x) => ids.includes(x))) await lib.putPlaylist({ ...p, removed: p.removed.filter((x) => !ids.includes(x)) })
  return lib.addToPlaylist(playlistId, ids)
}
const holds = async (playlistId: string, trackId: string) => !!(await lib.getPlaylist(playlistId))?.trackIds.includes(trackId)

export const addSongToPlaylist = defineAction({
  name: 'addSongToPlaylist', group: 'music', risk: 'normal', description: 'Add one song (by id, or found by name) to a playlist.',
  schema: z.object({ playlistId: z.string(), trackId: z.string().optional(), query: z.string().max(80).optional(), online: z.boolean().default(false) }),
  async run(p): Promise<ActionResult> {
    const pl = await lib.getPlaylist(p.playlistId)
    if (!pl) return fail(GONE)
    let track = p.trackId ? await lib.getTrack(p.trackId) : undefined
    let from = ''
    if (!track && p.query) {
      const all = await lib.listTracks()
      const found = bestSongs(all, p.query)
      const exact = findSongs(all, p.query).filter((m) => m.score >= 100)
      if (exact.length === 1) track = exact[0].track
      else if (found.length === 1) track = found[0]
      else if (found.length > 1) {
        const options = found.slice(0, 6)
        await patchContext({ pageAsk: { kind: 'song', playlistId: pl.id, ids: options.map((t) => t.id), at: Date.now() } })
        return ok(`Which one should I add to ${q(pl.name)}? Say the number, or “all”.\n${options.map((t, i) => `${i + 1}. ${t.title}${t.artist ? ` — ${t.artist}` : ''}`).join('\n')}`, { data: { asked: true } })
      } else {
        if (!radio.canDiscover()) return fail(`${q(p.query)} isn’t in your library, so nothing was added to ${q(pl.name)}. Searching YouTube needs internet and your YouTube key (Settings → Modules).`)
        if (!p.online && !c.webFetch()) {
          const question = `${q(p.query)} isn’t saved. Search YouTube for it and add it to ${q(pl.name)}?`
          await patchContext({ offer: { action: 'addSongToPlaylist', params: { ...p, online: true }, text: question } })
          return ok(`${question} Say “yes” or “no”.`, { data: { asked: true } })
        }
        let hit: Track | null
        try { hit = await radio.findSong(p.query) } catch (e) { return fail(`The YouTube search failed, so nothing was added. ${e instanceof Error ? e.message : ''} You can still search on YouTube and paste the link here.`, { card: { kind: 'music', title: `Search YouTube for ${q(p.query)}`, lines: ['Opens YouTube'], link: youTubeSearchUrl(p.query), tone: 'info' } }) }
        if (!hit) return fail(`I found no upload whose title matches ${q(p.query)}, so nothing was added.`)
        track = await c.keepTrack(hit, {}); from = ' from YouTube — check it is the version you meant'
      }
    }
    if (!track) return fail('I don’t know which song you mean. Name it, or open its menu first.')
    await patchContext({ lastTrack: { id: track.id } })
    await talkAbout(pl.id, pl.trackIds.includes(track.id) ? [] : [track.id])
    if (pl.trackIds.includes(track.id)) return ok(`${q(track.title)} is already in ${q(pl.name)}.`, { data: { playlistId: pl.id, trackId: track.id }, duplicate: true })
    await put(pl.id, [track.id])
    return ok(`Added ${q(track.title)} to ${q(pl.name)}${from}.`, { data: { playlistId: pl.id, trackId: track.id }, card: card(pl, [track.title]) })
  },
  verify: async (_p, r) => { const d = r.data as { asked?: boolean; playlistId: string; trackId: string }; return !!d.asked || holds(d.playlistId, d.trackId) },
})

export const addSoundtrackToPlaylist = defineAction({
  name: 'addSoundtrackToPlaylist', group: 'music', risk: 'normal', description: 'Add a film’s verified, playable soundtrack songs to a playlist.',
  schema: z.object({ playlistId: z.string(), movie: z.string().min(1).max(80), page: z.string().optional() }),
  async run(p): Promise<ActionResult> {
    const target = await lib.getPlaylist(p.playlistId)
    if (!target) return fail(GONE)
    const mine = (await lib.listPlaylists()).filter((x) => x.kind === 'movie' && x.expected && (p.page ? x.wiki === p.page : nameKey(x.entity ?? '') === nameKey(p.movie)))
    let source: Playlist | null | undefined = mine.length === 1 ? mine[0] : undefined
    if (!source) {
      if (!c.webFetch()) {
        await patchContext({ offer: { action: 'enableFetchThen', params: { action: 'addSoundtrackToPlaylist', params: p }, text: 'Turn on Web Fetch?' } })
        return ok(`The “${p.movie}” track list isn’t on this device and Web Fetch is off. Turn on Web Fetch?`, { data: { asked: true } })
      }
      try {
        const films = p.page ? [{ page: p.page, title: p.movie, description: 'film' }] : await findFilms(p.movie)
        if (!films.length) return fail(`I couldn’t find a film called “${p.movie}”, so I won’t guess its songs.`)
        if (films.length > 1) {
          const options = films.slice(0, 4)
          await patchContext({ pageAsk: { kind: 'film', playlistId: target.id, films: options.map((f) => ({ title: f.title, page: f.page, year: f.year })), at: Date.now() } })
          return ok(`Which film?\n${options.map((f, i) => `${i + 1}. ${f.title}${f.year ? ` (${f.year})` : ''} — ${f.description}`).join('\n')}`, { data: { asked: true } })
        }
        source = await c.soundtrackPlaylist(films[0])
      } catch (e) { return fail(e instanceof Error ? e.message : 'The soundtrack search failed.') }
    }
    if (!source?.expected) return fail(`I found no track list for “${p.movie}”, so nothing was added.`)
    // look for sources of the songs that aren't playable yet, with the same checks the soundtrack playlists use
    // not again for songs looked for within the hour: every search spends your YouTube quota
    const due = fetchable(source).some((e) => !e.checkedAt || Date.now() - e.checkedAt > 3600_000)
    const searched = due ? await fetchMissing(source.id).catch(() => null) : null
    source = (await lib.getPlaylist(source.id)) ?? source
    // what the list held before: another upload of the same song counts as already there, so it isn't added twice
    // (when the target is the film's own playlist, the search above has already put the new songs in)
    const have = await tracksOf(target)
    const there = (e: { title: string; trackId?: string }) => have.some((t) => t.id === e.trackId || titleHas(t.title, e.title, source!.entity ?? p.movie, source!.composer ?? ''))
    const playable = source.expected!.filter((e) => e.trackId && source!.trackIds.includes(e.trackId))
    const present = source.expected!.filter(there)
    const fresh = playable.filter((e) => !there(e))
    const missing = source.expected!.filter((e) => !playable.includes(e) && !there(e))
    if (fresh.length) await put(target.id, fresh.map((e) => e.trackId!))
    const lines = [
      fresh.length ? `Added ${fresh.length}: ${list(fresh.map((e) => e.title))}.` : 'Nothing new to add.',
      present.length ? `Already there: ${list(present.map((e) => e.title))}.` : '',
      missing.length ? `Not available: ${list(missing.map((e) => e.title))}${searched?.reason ? ` (${searched.reason.replace(/\.$/, '')})` : ''}.` : '',
    ].filter(Boolean)
    const now = (await lib.getPlaylist(target.id))!
    const data = { playlistId: target.id, ids: fresh.map((e) => e.trackId!) }
    await talkAbout(target.id, data.ids)
    if (data.ids.length === 1) await patchContext({ lastTrack: { id: data.ids[0] } })
    if (!playable.length && !present.length) return fail(`No song from “${p.movie}” has a playable source, so ${q(now.name)} is unchanged. ${lines.slice(1).join(' ')}`)
    return ok(`${q(now.name)} ← ${source.entity ?? p.movie} soundtrack.\n${lines.join('\n')}`, { data, card: card(now, [`${now.trackIds.length} songs`]) })
  },
  verify: async (_p, r) => { const d = r.data as { asked?: boolean; playlistId: string; ids: string[] }; if (d.asked) return true; const p = await lib.getPlaylist(d.playlistId); return d.ids.every((id) => p?.trackIds.includes(id)) },
})

export const enableFetchThen = defineAction({
  name: 'enableFetchThen', group: 'music', risk: 'low', description: 'Switch Web Fetch on and add the soundtrack that was asked for.',
  schema: z.object({ action: z.literal('addSoundtrackToPlaylist'), params: z.record(z.string(), z.unknown()) }),
  async run(p) {
    const { useApp } = await import('@/store/app')
    await useApp.getState().patchSettings({ agentAutoFetch: true })
    const r = await addSoundtrackToPlaylist.run(addSoundtrackToPlaylist.schema.parse(p.params))
    return { ...r, message: `Web Fetch is on. ${r.message}` }
  },
})

export const removeSongFromPlaylist = defineAction({
  name: 'removeSongFromPlaylist', group: 'music', risk: 'normal', description: 'Take one song out of a playlist (it stays in your library).',
  schema: z.object({ playlistId: z.string(), trackId: z.string() }),
  async run(p) {
    const [pl, t] = await Promise.all([lib.getPlaylist(p.playlistId), lib.getTrack(p.trackId)])
    if (!pl) return fail(GONE)
    if (!pl.trackIds.includes(p.trackId)) return fail(`${t ? q(t.title) : 'That song'} isn’t in ${q(pl.name)}.`)
    await lib.removeFromPlaylist(pl.id, p.trackId)
    await patchContext({ lastTrack: { id: p.trackId } })
    return ok(`Removed ${t ? q(t.title) : 'the song'} from ${q(pl.name)}. It stays in your library.`, { data: p })
  },
  verify: async (p) => !(await holds(p.playlistId, p.trackId)),
})

export const playPlaylist = defineAction({
  name: 'playPlaylist', group: 'music', risk: 'low', description: 'Play a playlist by id, optionally shuffled or from one of its songs.',
  schema: z.object({ playlistId: z.string(), shuffle: z.boolean().default(false), trackId: z.string().optional() }),
  async run(p) {
    const pl = await lib.getPlaylist(p.playlistId)
    if (!pl) return fail(GONE)
    let tracks = await tracksOf(pl)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) tracks = tracks.filter((t) => t.kind === 'local')
    if (!tracks.length) return fail(`${q(pl.name)} has nothing that can play right now.`)
    await usePlayer.getState().playTracks(tracks, Math.max(0, tracks.findIndex((t) => t.id === p.trackId)), { shuffle: p.shuffle })
    const s = usePlayer.getState()
    return s.status === 'error' ? fail(s.error ?? 'I couldn’t start playback.') : ok(`Playing ${q(pl.name)}${p.shuffle ? ' on shuffle' : ''} — now: ${q(s.current()?.title ?? '')}.`, { data: { playlistId: pl.id } })
  },
  verify: () => !!usePlayer.getState().current(),
})

const people = (t: Track) => `${t.artist ?? ''},${t.composer ?? ''}`.split(/,|&| and |\//).map((x) => nameKey(x)).filter((x) => x.length > 2)
export const createSimilarPlaylist = defineAction({
  name: 'createSimilarPlaylist', group: 'music', risk: 'normal', description: 'Make a playlist of saved songs that share singers, composers or albums with another one.',
  schema: z.object({ playlistId: z.string(), name: z.string().max(80).optional() }),
  async run(p) {
    const pl = await lib.getPlaylist(p.playlistId)
    if (!pl) return fail(GONE)
    const refs = await tracksOf(pl)
    const who = new Set(refs.flatMap(people)); const albums = new Set(refs.map((t) => nameKey(t.album ?? '')).filter(Boolean))
    if (!who.size && !albums.size) return fail(`The songs in ${q(pl.name)} have no singer, composer or album recorded, so I can’t tell what is similar.`)
    const inside = new Set(pl.trackIds)
    const found = (await lib.listTracks()).filter((t) => !inside.has(t.id) && !t.blocked)
      .map((t) => ({ t, s: people(t).filter((x) => who.has(x)).length * 2 + (t.album && albums.has(nameKey(t.album)) ? 1 : 0) }))
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 25).map((x) => x.t)
    if (!found.length) return fail(`No other saved song shares a singer, composer or album with ${q(pl.name)}, so I didn’t make a playlist.`)
    const r = await lib.createPlaylist(p.name ?? `Like ${pl.name}`.slice(0, 80), found.map((t) => t.id))
    if (!r.ok) return fail(r.error)
    if (r.duplicate) await put(r.value.id, found.map((t) => t.id))
    return ok(`${r.duplicate ? 'Updated' : 'Created'} ${q(r.value.name)} with ${found.length} saved song${found.length === 1 ? '' : 's'} sharing singers, composers or albums with ${q(pl.name)}.`, { data: { id: r.value.id, ids: found.map((t) => t.id) }, card: card(r.value, found.slice(0, 5).map((t) => t.title)) })
  },
  verify: async (_p, r) => { const d = r.data as { id: string; ids: string[] }; const p = await lib.getPlaylist(d.id); return d.ids.every((id) => p?.trackIds.includes(id)) },
})

export const getMonthlyPlays = defineAction({
  name: 'getMonthlyPlays', group: 'music', risk: 'low', description: 'What was played this month, from the play history.',
  schema: z.object({}),
  async run() {
    const from = new Date(); from.setDate(1); from.setHours(0, 0, 0, 0)
    const plays = (await lib.listHistory(100_000)).filter((e) => e.at >= from.getTime())
    const month = from.toLocaleDateString([], { month: 'long' })
    if (!plays.length) return ok(`No songs are recorded as played in ${month}.`)
    const count = new Map<string, number>(); for (const e of plays) count.set(e.title, (count.get(e.title) ?? 0) + 1)
    const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3)
    return ok(`${month}: ${plays.length} play${plays.length === 1 ? '' : 's'} of ${count.size} song${count.size === 1 ? '' : 's'}. Most played: ${top.map(([t, n]) => `${q(t)} (${n})`).join(', ')}. Hobbay records which songs you played, not for how long, so I can’t give listening time.`)
  },
})

export const PAGE_ACTIONS = [addSongToPlaylist, addSoundtrackToPlaylist, enableFetchThen, removeSongFromPlaylist, playPlaylist, createSimilarPlaylist, getMonthlyPlays]
