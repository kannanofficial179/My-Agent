import { z } from 'zod'
import type { Track } from '@/db/types'
import * as lib from '@/music/library'
import { usePlayer } from '@/music/player'
import { useSleep } from '@/music/sleep'
import { expandPlaylist } from '@/music/backends'
import { parseYouTubeUrl } from '@/music/youtube'
import { bestSongs, youTubeSearchUrl } from '@/music/search'
import { checkNetwork } from '@/lib/network'
import { streamingReport } from '@/music/streaming'
import { buildQueue, classifyMood, trackLanguage, LANGS, MODE_LIST, type Lang, type Mode } from '@/music/mood'
import * as radio from '@/music/discover'
import { setDj } from '@/music/dj'
import { useApp } from '@/store/app'
import { searchLibrary } from '@/music/universalSearch'
import { useSearch, type Shown } from '@/music/searchState'
import { patchContext } from '../context'
import { defineAction, fail, ok } from './types'
import { cut } from './util'

const autoFetch = () => !!useApp.getState().settings.agentAutoFetch
const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)
const now = () => usePlayer.getState()
const line = (t: Track) => `${t.title}${t.artist ? ` — ${t.artist}` : ''}`
const card = (title: string, lines: string[], tone: 'ok' | 'warn' | 'info' = 'ok') => ({ kind: 'music', title, lines, link: '/music', tone })
/** After one named song, "more" means more like it: its language and mood, not whatever was asked before. */
const remember = (t: Track) => setDj({ mode: classifyMood(t)[0]?.mode ?? 'surprise', language: trackLanguage(t) ?? undefined, startedAt: Date.now() })

type Pick = { tracks: Track[]; label: string }
async function pick(p: { mode: string; ids?: string[]; query?: string; playlist?: string; from?: number; to?: number }): Promise<Pick | { error: string }> {
  const all = await lib.listTracks()
  if (!all.length) return { error: 'Your music library is empty. Open Music and paste a song link to add your first track.' }
  switch (p.mode) {
    // exactly these saved songs ("play it" after adding one)
    case 'ids': { const t = (p.ids ?? []).map((id) => all.find((x) => x.id === id)).filter((x): x is Track => !!x); return t.length ? { tracks: t, label: t.length === 1 ? `“${cut(t[0].title, 40)}”` : 'those songs' } : { error: 'That song is no longer in your library.' } }
    case 'favourites': { const t = all.filter((x) => x.favourite); return t.length ? { tracks: t, label: 'your favourites' } : { error: 'You have no favourite tracks yet. Say “add this song to my favourites” while something is playing.' } }
    case 'offline': { const t = all.filter((x) => x.kind === 'local'); return t.length ? { tracks: t, label: 'your offline music' } : { error: 'Nothing in your library can play without internet right now.' } }
    case 'recent': { const t = lib.recentlyPlayed(all, 20); return t.length ? { tracks: t, label: 'what you played recently' } : { error: 'You haven’t played anything yet.' } }
    case 'added': {
      const t = p.from !== undefined ? lib.addedBetween(all, p.from, p.to ?? Date.now() + 1) : lib.recentlyAdded(all, 1)
      return t.length ? { tracks: t, label: t.length === 1 ? `“${t[0].title}”` : 'the songs you added then' } : { error: p.from !== undefined ? 'You didn’t add any songs in that period.' : 'I couldn’t find a recently added song.' }
    }
    case 'playlist': {
      const pls = await lib.listPlaylists(); const q = (p.playlist ?? '').toLowerCase().trim()
      const pl = pls.find((x) => x.name.toLowerCase() === q) ?? pls.find((x) => x.name.toLowerCase().includes(q) || q.includes(x.name.toLowerCase()))
      if (!pl) return { error: `I couldn’t find a playlist called “${p.playlist}”.` }
      const byId = new Map(all.map((t) => [t.id, t])); const t = pl.trackIds.map((i) => byId.get(i)).filter(Boolean) as Track[]
      return t.length ? { tracks: t, label: `your “${pl.name}” playlist` } : { error: `“${pl.name}” is empty — add some tracks first.` }
    }
    case 'search': { const t = bestSongs(all, p.query ?? ''); return t.length ? { tracks: t, label: t.length === 1 ? `“${cut(t[0].title, 40)}”` : `“${cut(p.query ?? '', 30)}”` } : { error: `Nothing in your library matches “${p.query}”.` } }
    default: return { tracks: all, label: 'your library' }
  }
}

export const getStreamingStatus = defineAction({
  name: 'getStreamingStatus', group: 'music', risk: 'low', description: 'Report the real network state, how much of the current song is buffered, and why music last stopped.',
  schema: z.object({}),
  async run() { return ok(streamingReport(await checkNetwork())) },
})

export const playMusic = defineAction({
  name: 'playMusic', group: 'music', risk: 'low', description: 'Play music from your library (favourites, offline, recent, a playlist, a search…).',
  schema: z.object({ mode: z.enum(['all', 'favourites', 'offline', 'recent', 'added', 'playlist', 'search', 'ids']).default('all'), ids: z.array(z.string()).optional(), query: z.string().optional(), playlist: z.string().optional(), from: z.number().optional(), to: z.number().optional(), shuffle: z.boolean().optional(), choose: z.boolean().optional(), thanglish: z.boolean().optional(), online: z.boolean().optional() }),
  async run(p) {
    const ticket = radio.claim()
    const r = await pick(p)
    if (p.mode === 'search' && 'error' in r && radio.canDiscover() && !p.online && !autoFetch()) {
      const question = p.thanglish ? `“${p.query}” un library-la illa. YouTube-la thedi play pannava?` : `“${p.query}” isn’t saved. Shall I search YouTube and play it?`
      await patchContext({ offer: { action: 'playMusic', params: { ...p, online: true }, text: question, otherwise: now().current() ? { action: 'getNowPlaying', params: {} } : { action: 'playMusic', params: { mode: 'all' } } } })
      return ok(`${question} Say “yes” to search, or “no” to use your saved songs.`, { data: { asked: true } })
    }
    if (p.mode === 'search' && 'error' in r && radio.canDiscover()) {
      const before = usePlayer.getState().queueId
      let song: Track | null
      try { song = await radio.findSong(p.query ?? '') } catch (e) { return fail(`“${p.query}” isn’t in your library, and the YouTube search failed. ${e instanceof Error ? e.message : ''} You can still search on YouTube and paste the link here.`, { card: { kind: 'music', title: `Search YouTube for “${cut(p.query ?? '', 30)}”`, lines: ['Opens YouTube'], link: youTubeSearchUrl(p.query ?? ''), tone: 'info' } }) }
      if (radio.stale(ticket) || usePlayer.getState().queueId !== before) return fail('Skipped — you asked for something else while I was searching.')
      if (!song) return fail(`I couldn’t find a song called “${p.query}” in your library or on YouTube, so the music is unchanged.`)
      await usePlayer.getState().playTracks([song], 0, { shuffle: false })
      if (now().status === 'error') return fail(now().error ?? 'I couldn’t start playback.')
      remember(song)
      return ok(`Playing ${cut(song.title, 60)} from YouTube.`, { data: { count: 1, trackId: song.id }, card: card('Now playing', [line(song)]) })
    }
    // Asked for a song that isn't saved: say so, and offer a YouTube search instead of pretending.
    if (p.mode === 'search' && ('error' in r)) {
      const q = p.query ?? ''; const off = !online()
      const text = p.thanglish ? `“${q}” un library-la illa.${off ? ' YouTube-la theda internet venum.' : ' YouTube-la thedi, andha video link-a inga paste pannunga; add panren.'}` : `“${q}” isn’t in your library.${off ? ' You’re offline; searching YouTube needs internet.' : ' Search YouTube, then paste the video link here and I’ll add it.'}`
      return fail(text, { card: off ? undefined : { kind: 'music', title: `Search YouTube for “${cut(q, 30)}”`, lines: ['Opens YouTube'], link: youTubeSearchUrl(q), tone: 'info' } })
    }
    if ('error' in r) return fail(r.error)
    // Several different songs fit one title: let the user pick.
    if (p.mode === 'search' && p.choose && r.tracks.length > 1) {
      const list = r.tracks.slice(0, 6); await patchContext({ pickSong: list.map((t) => t.id) })
      const lines = list.map((t, i) => `${i + 1}. ${line(t)} (${t.kind === 'local' ? 'on this device' : 'YouTube'})`)
      return ok(`${p.thanglish ? `“${p.query}”-ku ${list.length} songs irukku. Edhu venum? Number sollunga.` : `${list.length} songs match “${p.query}”. Which one? Say the number.`}
${lines.join('\n')}`, { data: { choose: true } })
    }
    let tracks = r.tracks
    const hasPlayable = tracks.some((t) => t.kind === 'local' || online())
    if (!hasPlayable) return fail('You’re offline, and these songs need internet to stream. Try again once you’re back online.')
    // Offline: only offer what can actually play.
    if (!online()) tracks = tracks.filter((t) => t.kind === 'local')
    const shuffle = p.shuffle ?? (p.mode === 'all' || p.mode === 'favourites' || p.mode === 'offline')
    await usePlayer.getState().playTracks(tracks, 0, { shuffle })
    const s = now()
    if (s.status === 'error') return fail(s.error ?? 'I couldn’t start playback.')
    const cur = s.current()
    if (p.mode === 'search' && cur) remember(cur)
    return ok(`Playing ${r.label}${shuffle && tracks.length > 1 ? ' on shuffle' : ''}${cur ? ` — now: ${cut(cur.title, 40)}` : ''}.${s.status === 'paused' && s.error ? ` ${s.error}` : ''}`, { data: { count: tracks.length, trackId: cur?.id }, card: card('Now playing', [cur ? line(cur) : '', `${tracks.length} track${tracks.length === 1 ? '' : 's'} queued`].filter(Boolean)) })
  },
  verify: (_p, r) => !!(r.data as { choose?: boolean; asked?: boolean }).choose || !!(r.data as { asked?: boolean }).asked || (['playing', 'loading', 'paused'].includes(now().status) && !!now().current()),
})

export const pauseMusic = defineAction({
  name: 'pauseMusic', group: 'music', risk: 'low', description: 'Pause the music.', schema: z.object({}),
  async run() { if (!now().current()) return fail('Nothing is playing.'); now().pause(); return ok('Music paused.') },
  verify: () => now().status !== 'playing',
})
export const resumeMusic = defineAction({
  name: 'resumeMusic', group: 'music', risk: 'low', description: 'Resume the music.', schema: z.object({}),
  async run() {
    if (!now().queue.length) { const f = await lib.listTracks(); if (!f.length) return fail('Your music library is empty.'); await now().playTracks(lib.recentlyPlayed(f, 1).length ? lib.recentlyPlayed(f, 1) : f.slice(0, 1)) } else await now().play()
    return now().status === 'error' ? fail(now().error ?? 'I couldn’t resume.') : ok('Resuming the music.')
  },
  verify: () => now().status === 'playing' || now().status === 'loading' || now().status === 'paused',
})
export const stopMusic = defineAction({ name: 'stopMusic', group: 'music', risk: 'low', description: 'Stop the music and clear the queue.', schema: z.object({}), async run() { now().stop(); const had = useSleep.getState().cancel(); return ok(had ? 'Music stopped, and the sleep timer is cancelled.' : 'Music stopped.') }, verify: () => now().status === 'idle' })
export const nextTrack = defineAction({
  name: 'nextTrack', group: 'music', risk: 'low', description: 'Skip to the next track.', schema: z.object({}),
  async run() { if (!now().queue.length) return fail('Nothing is queued.'); await now().next(); const c = now().current(); return ok(c ? `Next: ${cut(c.title, 50)}.` : 'That was the last track.') },
})
export const previousTrack = defineAction({
  name: 'previousTrack', group: 'music', risk: 'low', description: 'Go back to the previous track.', schema: z.object({}),
  async run() { if (!now().queue.length) return fail('Nothing is queued.'); await now().prev(); const c = now().current(); return ok(c ? `Back to: ${cut(c.title, 50)}.` : 'Done.') },
})
export const setMusicVolume = defineAction({
  name: 'setMusicVolume', group: 'music', risk: 'low', description: 'Set the music volume (0–100) or change it by a step.', schema: z.object({ percent: z.number().min(0).max(100).optional(), delta: z.number().min(-100).max(100).optional() }),
  async run(p) { const v = p.percent !== undefined ? p.percent / 100 : now().volume + (p.delta ?? 0) / 100; now().setVolume(v); return ok(`Volume is now ${Math.round(now().volume * 100)}%.`) },
})
export const getNowPlaying = defineAction({
  name: 'getNowPlaying', group: 'music', risk: 'low', description: 'What is playing right now.', schema: z.object({}),
  async run() { const c = now().current(); return c ? ok(`${now().status === 'playing' ? 'Playing' : 'Paused'}: ${line(c)}.`, { data: { id: c.id } }) : ok('Nothing is playing right now.') },
})
export const searchMusic = defineAction({
  name: 'searchMusic', group: 'music', risk: 'low', description: 'Search all of your music: songs, singers, composers, albums, film soundtracks, playlists, moods and languages.', schema: z.object({ query: z.string().min(1) }),
  async run(p) {
    const [tracks, playlists] = await Promise.all([lib.listTracks(), lib.listPlaylists()])
    const r = searchLibrary(p.query, tracks, playlists)
    const items: Shown['items'] = r.songs.length ? r.songs.slice(0, 6).map((hit) => ({ type: 'song' as const, hit }))
      : [...r.soundtracks, ...r.playlists].slice(0, 6).map((playlist) => ({ type: 'playlist' as const, playlist }))
    useSearch.getState().setQuery(p.query); useSearch.getState().setShown({ at: Date.now(), query: p.query, items })
    if (!r.total) return ok(`Nothing in your music matches “${p.query}”. I haven’t guessed any songs.`, { data: { ids: [] } })
    const lines: string[] = []
    const who = r.artists[0]
    if (who) lines.push(`${who.name} — ${who.roles.map((x) => (x === 'singer' ? 'singer' : 'composer')).join(' & ') || 'artist'}, ${who.songs.length} song${who.songs.length === 1 ? '' : 's'} saved`)
    items.forEach((it, i) => lines.push(`${i + 1}. ${it.type === 'song' ? line(it.hit.track!) : it.type === 'playlist' ? `${it.playlist.name}${it.playlist.kind === 'movie' ? ' (soundtrack)' : ''}` : it.name}`))
    if (!items.length && r.albums.length) lines.push(...r.albums.slice(0, 4).map((a) => `Album: ${a.name}`))
    if (r.more.length) lines.push(`${r.more.length} more named on soundtracks but not playable yet`)
    const parts = [r.songs.length && `${r.songs.length} song${r.songs.length === 1 ? '' : 's'}`, r.artists.length && `${r.artists.length} artist${r.artists.length === 1 ? '' : 's'}`, (r.soundtracks.length + r.albums.length) && `${r.soundtracks.length + r.albums.length} album/soundtrack${r.soundtracks.length + r.albums.length === 1 ? '' : 's'}`, r.playlists.length && `${r.playlists.length} playlist${r.playlists.length === 1 ? '' : 's'}`].filter(Boolean).join(', ')
    return ok(`For “${p.query}” I found ${parts || 'metadata only'}. Say “play the second one” to play from the list.`, { data: { ids: r.songs.slice(0, 6).map((x) => x.id) }, card: card('Music', lines) })
  },
})
export const favouriteCurrentTrack = defineAction({
  name: 'favouriteCurrentTrack', group: 'music', risk: 'normal', description: 'Add the track that is playing (or one found by name) to your favourites.', schema: z.object({ query: z.string().optional(), value: z.boolean().default(true) }),
  async run(p) {
    let t: Track | null | undefined = p.query ? lib.searchTracks(await lib.listTracks(), p.query)[0] : now().current()
    if (!t) return fail(p.query ? `I couldn’t find “${p.query}” in your library.` : 'Nothing is playing, so there is nothing to favourite. Tell me which song, or start one first.')
    const n = await lib.toggleFavourite(t.id, p.value); if (!n) return fail('That track no longer exists.')
    usePlayer.getState().patchTrack(n)
    return ok(p.value ? `Added “${cut(n.title, 50)}” to your favourites.` : `Removed “${cut(n.title, 50)}” from your favourites.`, { data: { id: n.id } })
  },
  verify: async (p, r) => (await lib.getTrack((r.data as { id: string }).id))?.favourite === p.value,
})
export const createMusicPlaylist = defineAction({
  name: 'createMusicPlaylist', group: 'music', risk: 'normal', description: 'Create a playlist (optionally with the current track or your favourites).', schema: z.object({ name: z.string().min(1).max(80), withCurrent: z.boolean().default(false), withFavourites: z.boolean().default(false), of: z.string().max(60).optional(), online: z.boolean().default(false) }),
  async run(p) {
    if (p.of) {                                     // "a playlist of Hindi songs": fill it from the library, or don't create it
      const all = await lib.listTracks(); const want = p.of.toLowerCase().trim()
      const lang = LANGS.find((l) => new RegExp(`\\b${l}\\b`).test(want)) as Lang | undefined
      const mode = MODE_LIST.find((m) => want.replace(/[^a-z]/g, '').includes(m)) as Mode | undefined
      let found = mode ? buildQueue(all, { mode, language: lang, limit: 100 }).tracks : lang ? all.filter((t) => trackLanguage(t) === lang) : bestSongs(all, want)
      if (!found.length && (lang || mode) && radio.canDiscover() && !p.online && !autoFetch()) {
        const question = `You have no ${p.of} song saved. Shall I fetch some from YouTube for this playlist?`
        await patchContext({ offer: { action: 'createMusicPlaylist', params: { ...p, online: true }, text: question } })
        return ok(`${question} Say “yes” or “no”.`, { data: { asked: true } })
      }
      if (!found.length && (lang || mode) && radio.canDiscover()) {
        try { found = (await radio.findBatch({ language: lang, mode }, 0, [])).tracks.slice(0, radio.TARGET) } catch { /* reported below */ }
        for (const t of found) await lib.putTrack(t)
      }
      if (!found.length) return fail(`I didn’t create the playlist: none of your ${all.length} saved songs can be identified as ${p.of}. Add some ${p.of} songs first.`)
      const r = await lib.createPlaylist(p.name); if (!r.ok) return fail(r.error)
      const before = r.value.trackIds.length; const full = await lib.addToPlaylist(r.value.id, found.map((t) => t.id)); if (!full) return fail('I couldn’t add songs to that playlist.')
      const n = full.trackIds.length - before
      return ok(`${r.duplicate ? 'Updated' : 'Created'} “${full.name}”: added ${n} song${n === 1 ? '' : 's'}, ${full.trackIds.length} in total.${lang ? ' Language is judged from song names and singers, so please check the list.' : ''}`, { data: { id: full.id }, card: card(full.name, found.slice(0, 6).map(line)) })
    }
    const ids: string[] = []; const c = now().current(); if (p.withCurrent && c) ids.push(c.id); if (p.withFavourites) ids.push(...(await lib.listTracks()).filter((t) => t.favourite).map((t) => t.id))
    const r = await lib.createPlaylist(p.name, ids); if (!r.ok) return fail(r.error)
    return ok(r.duplicate ? `You already have a playlist called “${r.value.name}”.` : `Created the playlist “${r.value.name}”${ids.length ? ` with ${r.value.trackIds.length} track${r.value.trackIds.length === 1 ? '' : 's'}` : ''}. Add songs from the Music screen or say “add this song to ${r.value.name}”.`, { data: { id: r.value.id }, duplicate: r.duplicate, card: card(r.value.name, [`${r.value.trackIds.length} tracks`]) })
  },
  verify: async (_p, r) => !!(r.data as { asked?: boolean }).asked || !!(await lib.getPlaylist((r.data as { id: string }).id)),
})
export const addCurrentToPlaylist = defineAction({
  name: 'addCurrentToPlaylist', group: 'music', risk: 'normal', description: 'Add the playing track to a playlist.', schema: z.object({ playlist: z.string().min(1) }),
  async run(p) {
    const c = now().current(); if (!c) return fail('Nothing is playing, so there is nothing to add.')
    const pls = await lib.listPlaylists(); const pl = pls.find((x) => x.name.toLowerCase() === p.playlist.toLowerCase()) ?? pls.find((x) => x.name.toLowerCase().includes(p.playlist.toLowerCase()))
    if (!pl) return fail(`I couldn’t find a playlist called “${p.playlist}”. Say “create a ${p.playlist} playlist” first.`)
    await lib.addToPlaylist(pl.id, [c.id]); return ok(`Added “${cut(c.title, 40)}” to “${pl.name}”.`, { data: { id: pl.id, trackId: c.id } })
  },
  verify: async (_p, r) => (await lib.getPlaylist((r.data as { id: string }).id))?.trackIds.includes((r.data as { trackId: string }).trackId) ?? false,
})
export const addYouTubeLink = defineAction({
  name: 'addYouTubeLink', group: 'music', risk: 'normal', description: 'Save a song link to your library; the song name is fetched automatically.', schema: z.object({ url: z.string().min(1), title: z.string().optional(), play: z.boolean().default(false) }),
  async run(p) {
    // A playlist or mix link: read the songs inside and save each one separately (up to 30 from chat).
    const parsed = parseYouTubeUrl(p.url)
    if (parsed.ok && parsed.ref.kind === 'playlist') {
      const detected = await expandPlaylist(parsed.ref.listId!, { limit: 200 }); const ids = detected.slice(0, 50)
      if (!ids.length) return fail('I couldn’t read the songs in that playlist (are you offline, or is it private?). You can paste the songs’ links one by one instead.')
      const saved: Track[] = []; const added: string[] = []; const existing: string[] = []; let failed = 0
      for (const id of ids) { const r = await lib.addYouTubeTrack({ url: `https://www.youtube.com/watch?v=${id}` }); if (r.ok) { saved.push(r.value); (r.duplicate ? existing : added).push(r.value.id) } else failed++ }
      if (!saved.length) return fail('None of those songs could be saved.')
      if (p.play) await usePlayer.getState().playTracks(saved)
      await patchContext({ lastImport: { added, existing }, lastTrack: undefined })
      const unnamed = saved.filter((t) => t.title === 'Untitled song' && added.includes(t.id)).length
      const total = (await lib.listTracks()).length
      const lines = [`Found in playlist: ${detected.length}`, `Newly saved: ${added.length}`, `Already in library: ${existing.length}`, `Failed: ${failed}`, ...(unnamed ? [`No name found (may be private or unavailable): ${unnamed}`] : []), ...(detected.length > ids.length ? [`Not imported (limit ${ids.length} per paste): ${detected.length - ids.length}`] : []), `Library total now: ${total}`]
      return ok(`Playlist import done.\n${lines.join('\n')}`, { data: { id: saved[0].id }, card: card('Playlist saved', saved.slice(0, 5).map((t) => t.title), 'ok') })
    }
    const r = await lib.addYouTubeTrack({ url: p.url, title: p.title }); if (!r.ok) return fail(r.error)
    if (p.play) await usePlayer.getState().playTracks([r.value])
    await patchContext({ lastTrack: { id: r.value.id } })
    return ok(r.duplicate ? `“${cut(r.value.title, 40)}” is already in your library.` : `Saved “${cut(r.value.title, 40)}” to your library.${p.title ? '' : ' I fetched the name automatically — you can rename it in Music.'}`, { data: { id: r.value.id }, duplicate: r.duplicate, card: card('Song saved', [r.value.title], 'ok') })
  },
  verify: async (_p, r) => !!(await lib.getTrack((r.data as { id: string }).id)),
})
export const MUSIC_ACTIONS = [getStreamingStatus, playMusic, pauseMusic, resumeMusic, stopMusic, nextTrack, previousTrack, setMusicVolume, getNowPlaying, searchMusic, favouriteCurrentTrack, createMusicPlaylist, addCurrentToPlaylist, addYouTubeLink]
