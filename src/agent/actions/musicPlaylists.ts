import { z } from 'zod'
import type { Playlist } from '@/db/types'
import * as c from '@/music/collections'
import * as lib from '@/music/library'
import { fetchMissing, fetchable } from '@/music/missing'
import { nameKey } from '@/music/catalogue'
import { useApp } from '@/store/app'
import { MODE_LIST, type Mode } from '@/music/mood'
import { findFilms, type Film } from '@/music/soundtrack'
import { patchContext } from '../context'
import { defineAction, fail, ok, type ActionResult } from './types'

const card = (p: Playlist, lines: string[]) => ({ kind: 'music', title: p.name, lines, link: `/music?tab=playlists&open=${p.id}`, tone: 'ok' as const })
const remember = (playlistId: string) => patchContext({ musicList: { playlistId, at: Date.now() } })
/** Newer requests win: a slow search that finishes late says nothing and changes nothing in the conversation. */
let latest = 0

async function listing(p: Playlist, titles = 8) {
  const names = p.expected ? p.expected.map((e) => `${e.trackId && p.trackIds.includes(e.trackId) ? '▶' : '○'} ${e.title}`) : (await Promise.all(p.trackIds.slice(0, titles).map((id) => lib.getTrack(id)))).map((t) => t?.title ?? '').filter(Boolean)
  return names.slice(0, titles)
}

async function playIds(ids: string[]) {
  const tracks = (await Promise.all(ids.map((id) => lib.getTrack(id)))).filter((t) => !!t)
  const { usePlayer } = await import('@/music/player')
  await usePlayer.getState().playTracks(tracks, 0)
  return tracks[0]?.title
}

/** After showing a soundtrack: offer to find what is missing, unless that was already turned down. */
async function offerMissing(p: Playlist): Promise<string> {
  const missing = fetchable(p)
  if (!missing.length || p.declined === c.declinedKey(p)) return ''
  const question = `Should I search for the remaining ${missing.length} and add ${missing.length === 1 ? 'it' : 'them'}?`
  await patchContext({ offer: { action: 'addMissingTracks', params: { id: p.id }, text: question, otherwise: { action: 'declineMissingTracks', params: { id: p.id } } } })
  return ` ${question}`
}

/** Web Fetch off: say so and offer to switch it on; "yes" then does what was asked. */
async function askFetch(then: { action: string; params: unknown }, what: string): Promise<ActionResult> {
  await patchContext({ offer: { action: 'enableMusicFetch', params: then, text: 'Turn on Web Fetch?' } })
  return ok(`${what} isn’t on this device and Web Fetch is off, so I haven’t searched online. Turn on Web Fetch?`)
}

async function show(film: Film, play: boolean, ticket: number): Promise<ActionResult> {
  const p = await c.soundtrackPlaylist(film)
  if (ticket !== latest) return ok('')
  if (!p) return fail(`I found the film “${film.title}”, but its article has no soundtrack track list, so I haven’t made a playlist.`)
  await remember(p.id)
  let playing = ''
  if (play && p.trackIds.length) {
    playing = ` Playing “${await playIds(p.trackIds)}”.`
  }
  return describe(p, playing)
}

async function describe(p: Playlist, playing = ''): Promise<ActionResult> {
  // "Auto-add" is your standing yes; otherwise ask before changing the playlist
  if (useApp.getState().settings.musicAutoAdd && c.webFetch() && fetchable(p).length) {
    const r = await fetchMissing(p.id)
    if (r) p = r.playlist
    return ok(`${p.name}: ${c.summary(p)}.${playing}${r?.added.length ? ` Added ${r.added.length} automatically.` : ''}`, { card: card(p, await listing(p, 3)), data: { id: p.id } })
  }
  return ok(`${p.name}: ${c.summary(p)}.${playing}${await offerMissing(p)}`, { card: card(p, await listing(p, 3)), data: { id: p.id } })
}

export const showSoundtrack = defineAction({
  name: 'showSoundtrack', group: 'music', risk: 'low', description: 'Find a film’s soundtrack and make its playlist from the songs that can be played.',
  schema: z.object({ movie: z.string().min(1).max(80), page: z.string().optional(), play: z.boolean().default(false) }),
  async run(p) {
    const ticket = ++latest
    try {
      const have = (await lib.listPlaylists()).filter((x) => x.kind === 'movie' && (p.page ? x.wiki === p.page : nameKey(x.entity ?? '') === nameKey(p.movie)))
      if (have.length === 1) {                                           // already organised: no search needed
        await remember(have[0].id)
        if (p.play && have[0].trackIds.length) await playIds(have[0].trackIds)
        return await describe(have[0])
      }
      if (!c.webFetch()) return await askFetch({ action: 'showSoundtrack', params: p }, `The “${p.movie}” soundtrack`)
      const films = p.page ? [{ page: p.page, title: p.movie, description: 'film' }] : await findFilms(p.movie)
      if (!films.length) return fail(`I couldn’t find a film called “${p.movie}” on Wikipedia, so I won’t guess its songs.`)
      if (films.length > 1) {
        const options = films.slice(0, 4)
        await patchContext({ musicChoice: { options, play: p.play, at: Date.now() } })
        return ok(`I found ${options.length} films called “${options[0].title}”. Which one did you mean?\n${options.map((f, i) => `${i + 1}. ${f.title}${f.year ? ` (${f.year})` : ''} — ${f.description}`).join('\n')}`)
      }
      return await show(films[0], p.play, ticket)
    } catch (e) { return fail(e instanceof Error ? e.message : 'The soundtrack search failed.') }
  },
})

export const createArtistPlaylist = defineAction({
  name: 'createArtistPlaylist', group: 'music', risk: 'low', description: 'Make or extend a composer’s or singer’s playlist with verified songs.',
  schema: z.object({ artist: z.string().min(2).max(60), role: z.enum(['composer', 'singer']).default('composer'), more: z.boolean().default(false), era: z.enum(['old', 'latest']).optional(), mode: z.enum(MODE_LIST as [Mode, ...Mode[]]).optional(), into: z.string().optional() }),
  async run(p) {
    const mine = (await lib.listPlaylists()).find((x) => x.kind === p.role && nameKey(x.entity ?? '') === nameKey(p.artist))
    if (!mine && !c.webFetch() && !(await lib.listTracks()).some((t) => c.creditedTo(t, p.artist, p.role))) return askFetch({ action: 'createArtistPlaylist', params: p }, `Music by ${p.artist}`)
    const r = await c.artistPlaylist(p.artist, p.role, p)
    if (!r.playlist) return fail(`I found no verified songs ${p.role === 'composer' ? 'composed' : 'sung'} by ${p.artist}, so I didn’t make a playlist.${r.reason ? ` ${r.reason}` : ''}`)
    await remember(r.playlist.id)
    const n = r.playlist.trackIds.length
    const did = p.more ? (r.added ? `Added ${r.added} to “${r.playlist.name}” — ${n} songs now.` : `I found nothing new for “${r.playlist.name}”; it still has ${n} songs.`) : `Your ${r.playlist.name} has ${n} verified song${n === 1 ? '' : 's'} ready to play${r.playlist.expected ? ` (${r.playlist.expected.length} identified)` : ''}.`
    return ok(`${did}${r.reason ? ` ${r.reason}` : ''}`, { card: card(r.playlist, await listing(r.playlist, 3)), data: { id: r.playlist.id } })
  },
})

export const addMissingTracks = defineAction({
  name: 'addMissingTracks', group: 'music', risk: 'low', description: 'Search again for a soundtrack playlist’s missing songs and add the verified, playable ones.',
  schema: z.object({ id: z.string() }),
  async run(p) {
    const r = await fetchMissing(p.id)
    if (!r) return fail('That playlist has no soundtrack list to complete.')
    await remember(r.playlist.id)
    if (!r.total) return ok(`“${r.playlist.name}” has nothing left to fetch. Now ${c.summary(r.playlist)}.`)
    const quote = (list: string[]) => list.map((x) => `“${x}”`).join(', ')
    const left = r.notFound.length ? ` I couldn’t add ${r.reason ? `${quote(r.notFound.map((x) => x.title))}: ${r.reason}` : `${r.notFound.map((x) => `“${x.title}” (${x.reason})`).join(', ')}.`}` : ''
    const text = `${r.added.length ? `Added ${quote(r.added)}.` : 'I added nothing.'}${left} Now ${c.summary(r.playlist)}.`
    if (!c.webFetch() && r.notFound.length) {
      await patchContext({ offer: { action: 'enableMusicFetch', params: { action: 'addMissingTracks', params: { id: p.id } }, text: 'Turn on Web Fetch?' } })
      return ok(`${text} Turn on Web Fetch?`)
    }
    return r.added.length ? ok(text, { card: card(r.playlist, await listing(r.playlist)) }) : fail(text)
  },
})
export const declineMissingTracks = defineAction({
  name: 'declineMissingTracks', group: 'music', risk: 'low', description: 'Leave a soundtrack playlist as it is.',
  schema: z.object({ id: z.string() }),
  async run(p) { await c.declineMissing(p.id); return ok('Okay — I left the playlist as it is.') },
})

export const enableMusicFetch = defineAction({
  name: 'enableMusicFetch', group: 'music', risk: 'low', description: 'Switch Web Fetch on and carry on with the music request.',
  schema: z.object({ action: z.enum(['showSoundtrack', 'createArtistPlaylist', 'addMissingTracks']), params: z.record(z.string(), z.unknown()) }),
  async run(p) {
    await useApp.getState().patchSettings({ agentAutoFetch: true })
    const next = p.action === 'showSoundtrack' ? showSoundtrack : p.action === 'addMissingTracks' ? addMissingTracks : createArtistPlaylist
    const r = await next.run(next.schema.parse(p.params) as never)
    return { ...r, message: `Web Fetch is on. ${r.message}` }
  },
})

export const MUSIC_PLAYLIST_ACTIONS = [enableMusicFetch, showSoundtrack, createArtistPlaylist, addMissingTracks, declineMissingTracks]
