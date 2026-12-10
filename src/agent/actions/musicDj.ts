import { z } from 'zod'
import type { Track } from '@/db/types'
import * as lib from '@/music/library'
import { usePlayer } from '@/music/player'
import { useSleep, fmtRemaining } from '@/music/sleep'
import { MODE_LIST, buildQueue, similarTracks, classifyMood, classifyTrack, songInfo, modeLabel, trackLanguage, type Mode, type Lang, LANGS } from '@/music/mood'
import { getDj, setDj } from '@/music/dj'
import * as radio from '@/music/discover'
import { findArtist, GENRES } from '@/music/request'
import { recordMiss } from '@/music/diagnostics'
import { defineAction, fail, ok } from './types'
import { patchContext } from '../context'
import { useApp } from '@/store/app'
import { cut } from './util'

const P = () => usePlayer.getState()
const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)
const line = (t: Track) => `${t.title}${t.artist ? ` — ${t.artist}` : ''}`
/** Song — artist · movie · why it was picked. */
const why = (m: Mode) => (t: Track) => { const i = songInfo(t); const r = classifyTrack(t, m).why; return [`${i.title}${t.artist ? ` — ${t.artist}` : ''}`, i.movie, r].filter(Boolean).join(' · ') }
const teach = (m: Mode) => ` To teach me, play a song and say “indha song ${modeLabel(m).toLowerCase()}-ah irukku”, or use ⋯ → Edit details in Music.`
const mode = z.enum(MODE_LIST as [Mode, ...Mode[]]); const language = z.enum(LANGS as [Lang, ...Lang[]])
const card = (title: string, lines: string[], tone: 'ok' | 'warn' | 'info' = 'ok') => ({ kind: 'music', title, lines, link: '/music', tone })

/** Real, playable tracks only: offline, streamed songs are left out (and counted). */
async function candidates() { const all = await lib.listTracks(); const can = all.filter((t) => t.kind === 'local' || online()); return { all, can, offlineSkipped: all.length - can.length } }
const byArtist = (t: Track, artist: string) => { const re = findArtist(artist)?.re; const x = `${t.artist ?? ''} ${t.title} ${(t.tags ?? []).join(' ')}`; return re ? re.test(x) : x.toLowerCase().includes(artist.toLowerCase()) }
async function plan(p: { mode: Mode; language?: Lang; artist?: string; genre?: string; count?: number; boost?: 'energetic' | 'calmer'; exclude?: string[]; fresh?: boolean }) {
  const found = await candidates(); const { all, offlineSkipped } = found
  const can = found.can.filter((t) => (!p.artist || byArtist(t, p.artist)) && (!p.genre || `${t.title} ${t.genre ?? ''} ${(t.tags ?? []).join(' ')}`.toLowerCase().includes(p.genre)))
  const history = (await lib.listHistory(100)).map((h) => ({ trackId: h.trackId, at: h.at }))
  const cur = P().current()?.id; const last = getDj()?.lastIds
  return { all, offlineSkipped, plan: buildQueue(can, { mode: p.mode, language: p.language, limit: p.count ?? 12, boost: p.boost, history, exclude: p.exclude, currentId: cur, avoid: p.fresh ? last : undefined }) }
}
const noMatch = (m: Mode, lang: Lang | undefined, n: number, alts: Track[], total: number, nearby: Track[] = []) =>
  `I found ${n === 0 ? 'no' : 'only one'} suitable ${lang ? `${lang} ` : ''}${modeLabel(m)} song${n === 1 ? '' : 's'} in your library of ${total}. I only use songs you really have, and the mood comes from their metadata, so I won’t pretend there are more.${nearby.length ? ` Close matches you could try: ${nearby.slice(0, 3).map((t) => cut(t.title, 28)).join(', ')}.` : alts.length ? ` Your most-played songs instead: ${alts.slice(0, 3).map((t) => cut(t.title, 28)).join(', ')}.` : ''}`

export const analyseAvailableTracks = defineAction({
  name: 'analyseAvailableTracks', group: 'music', risk: 'low', description: 'Count the songs in your library that fit each mood (estimated from titles, artists and language — audio is not analysed).', schema: z.object({}),
  async run() {
    const all = await lib.listTracks(); if (!all.length) return fail('Your music library is empty. Add songs in Music first.')
    const tally = new Map<Mode, number>(); for (const t of all) for (const c of classifyMood(t).slice(0, 2)) tally.set(c.mode, (tally.get(c.mode) ?? 0) + 1)
    const lines = [...tally].sort((a, b) => b[1] - a[1]).map(([m, n]) => `${modeLabel(m)}: ${n}`)
    return ok(`Your library has ${all.length} songs. Estimated moods (from titles/artists): ${lines.join(', ') || 'no clear mood words found'}.`, { data: { total: all.length, moods: Object.fromEntries(tally) }, card: card('Library moods', lines.length ? lines : ['No mood words found in your titles'], 'info') })
  },
})
export const classifyMusicMood = defineAction({
  name: 'classifyMusicMood', group: 'music', risk: 'low', description: 'Estimate the mood of a song (the playing one, or found by name).', schema: z.object({ query: z.string().optional() }),
  async run(p) {
    const t = p.query ? lib.searchTracks(await lib.listTracks(), p.query)[0] : P().current(); if (!t) return fail(p.query ? `I couldn’t find “${p.query}” in your library.` : 'Nothing is playing.')
    const m = classifyMood(t).slice(0, 3); const lang = trackLanguage(t)
    return ok(m.length ? `“${cut(t.title, 40)}” looks like ${m.map((x) => modeLabel(x.mode)).join(' / ')}${lang ? ` (${lang})` : ''} — estimated from its title/artist, not measured from the audio.` : `I can’t tell the mood of “${cut(t.title, 40)}” from its title or artist, and I don’t analyse the audio.`, { data: { id: t.id, moods: m } })
  },
})
export const searchMusicLibrary = defineAction({
  name: 'searchMusicLibrary', group: 'music', risk: 'low', description: 'Search your music library by title, artist or album.', schema: z.object({ query: z.string().min(1) }),
  async run(p) { const t = lib.searchTracks(await lib.listTracks(), p.query).slice(0, 8); return t.length ? ok(`Found ${t.length}: ${t.map((x) => cut(x.title, 28)).join(', ')}.`, { data: { ids: t.map((x) => x.id) } }) : fail(`Nothing in your library matches “${p.query}”.`) },
})

export const generateMusicQueue = defineAction({
  name: 'generateMusicQueue', group: 'music', risk: 'low', description: 'Build a queue for a mood from the songs really in your library; optionally start it.',
  schema: z.object({ mode, language: language.optional(), count: z.number().int().min(1).max(100).optional(), boost: z.enum(['energetic', 'calmer']).optional(), play: z.boolean().default(true), add: z.boolean().default(false), keepCurrent: z.boolean().default(false), fresh: z.boolean().default(false), artist: z.string().max(60).optional(), genre: z.enum(GENRES as [string, ...string[]]).optional(), single: z.boolean().default(false), avoidHeard: z.boolean().default(false), /** the user has said yes to fetching from YouTube */ online: z.boolean().default(false) }),
  async run(p) {
    const ticket = radio.claim(); const before = P().queueId
    const wanted = { language: p.language, artist: p.artist, genre: p.genre, mode: p.mode }
    const open = !!(p.language || p.artist || p.genre)            // a named language / artist / genre: YouTube can add to the library
    const name = radio.radioName(wanted) || modeLabel(p.mode)
    const target = p.single ? 1 : p.count ?? (open ? radio.TARGET : 12)
    const { all, plan: q, offlineSkipped } = await plan({ ...p, count: target })
    if (p.avoidHeard) { const heard = new Set((await lib.listHistory(200)).map((h) => h.trackId)); q.tracks = q.tracks.filter((t) => !heard.has(t.id)); q.matched = q.tracks.length }
    const canWeb = radio.canDiscover() && p.play && (open || !q.matched)
    const allowed = p.online || !!useApp.getState().settings.agentAutoFetch
    const web = canWeb && allowed                                 // fetched only with a "yes" or the Auto-fetch setting
    /** Ask before fetching; "no" keeps to the saved songs. */
    const ask = async (question: string, yes: Record<string, unknown>) => {
      await patchContext({ offer: { action: 'generateMusicQueue', params: { ...p, ...yes, online: true }, text: question, otherwise: P().queue.length ? { action: 'getPlaybackStatus', params: {} } : { action: 'playMusic', params: { mode: 'all' } } } })
      return `${question} Say “yes” to fetch, or “no” to use your saved songs.`
    }
    const superseded = () => radio.stale(ticket) || P().queueId !== before

    if (!q.matched && canWeb && !allowed) return ok(await ask(`You have no ${name} song saved. Shall I fetch ${p.single ? 'one' : 'them'} from YouTube?`, {}), { data: { asked: true, count: 0 } })
    // Nothing saved fits: search first, and leave the current music alone until real songs are in hand.
    if (!q.matched && web) {
      let batch: Awaited<ReturnType<typeof radio.findBatch>>
      try { batch = await radio.findBatch(wanted, 0, p.add ? P().queue : [], p) } catch (e) { return fail(`I couldn’t search for ${name} songs, so the music is unchanged. ${e instanceof Error ? e.message : ''}`) }
      if (superseded()) return fail('Skipped — you asked for something else while I was searching.')
      if (batch.tracks.length) {
        const first = batch.tracks.slice(0, target)
        if (p.add && P().queue.length) { first.slice(0, p.count ?? 10).forEach((t) => P().enqueue(t)); setDj({ ...wanted, startedAt: Date.now() }); return ok(`Added ${Math.min(first.length, p.count ?? 10)} ${name} songs from YouTube to the queue.`, { data: { count: first.length, ids: first.map((t) => t.id) }, card: card('Added to queue', first.slice(0, 5).map(line)) }) }
        await P().playTracks(p.single ? first.slice(0, 1) : [first[0]], 0, { shuffle: false })
        if (P().status === 'error') return fail(P().error ?? 'I couldn’t start playback.')
        setDj({ ...wanted, boost: p.boost, startedAt: Date.now(), lastIds: first.map((t) => t.id) })
        if (!p.single) void radio.fill(wanted, { ticket, target, first: first.slice(1), found: batch.found, fromRound: 1, avoidHeard: p.avoidHeard })
        return ok(`${name}: playing ${cut(first[0].title, 40)} from YouTube.${p.single ? '' : ` ${first.length - 1} more found so far; I’m preparing the queue while it plays.`}`, { data: { count: 1, ids: [first[0].id], source: 'youtube' }, card: card(`${name} Radio`, first.slice(0, 5).map(line)) })
      }
      return fail(`I searched your library and YouTube but couldn’t confirm any ${name} song, so the music is unchanged.`)
    }
    if (!all.length) return fail('Your music library is empty. Open Music and add songs first.')
    if (!q.matched) recordMiss(p.mode, all.length)
    if (!q.matched) return fail((p.artist || p.genre ? `I found no ${name} song in your library of ${all.length}.` : noMatch(p.mode, p.language, 0, q.alternatives, all.length, q.nearby) + teach(p.mode)) + (open && !radio.canDiscover() ? ' Add a YouTube API key in Settings → Modules and I can find them on YouTube.' : ''), { data: { alternatives: q.alternatives.map((t) => t.id), nearby: q.nearby.map((t) => t.id) } })
    const s = P()
    if (p.add && s.queue.length) {                                               // "innum 5 mass songs add pannu": only songs not already queued
      const have = new Set(s.queue.map((t) => t.id)); const fresh = q.tracks.filter((t) => !have.has(t.id)).slice(0, p.count ?? 5)
      if (!fresh.length && web) {
        let found: Track[]
        try { found = (await radio.findBatch(wanted, 0, s.queue, p)).tracks.slice(0, p.count ?? 10) } catch (e) { return fail(`I couldn’t search for more ${name} songs. ${e instanceof Error ? e.message : ''}`) }
        if (superseded()) return fail('Skipped — you asked for something else while I was searching.')
        if (!found.length) return fail(`I couldn’t confirm any more ${name} songs on YouTube.`)
        found.forEach((t) => P().enqueue(t)); setDj({ ...wanted, boost: p.boost, startedAt: Date.now() })
        return ok(`Added ${found.length} ${name} song${found.length === 1 ? '' : 's'} from YouTube to the queue.`, { data: { count: found.length, ids: found.map((t) => t.id) }, card: card('Added to queue', found.slice(0, 5).map(line)) })
      }
      if (!fresh.length && canWeb) return ok(await ask(`Every saved ${name} song is already queued. Shall I fetch more from YouTube?`, {}), { data: { asked: true, count: 0 } })
      if (!fresh.length) return fail('Everything that fits is already in your queue.')
      fresh.forEach((t) => P().enqueue(t)); setDj({ ...wanted, boost: p.boost, startedAt: Date.now() })
      return ok(`Added ${fresh.length} ${modeLabel(p.mode)} song${fresh.length === 1 ? '' : 's'} to the queue.`, { data: { count: fresh.length, ids: fresh.map((t) => t.id) }, card: card('Added to queue', fresh.map(why(p.mode))) })
    }
    if (!p.play) return ok(`Prepared ${q.matched} ${modeLabel(p.mode)} songs (not started).`, { data: { count: q.matched, ids: q.tracks.map((t) => t.id) }, card: card(`${modeLabel(p.mode)} queue`, q.tracks.slice(0, 6).map(line), 'info') })
    const playing = s.status === 'playing' && !!s.current()
    if (p.keepCurrent && playing) {                                              // change the mood without restarting the current song
      const cur = s.current()!; s.clearQueue(true); q.tracks.filter((t) => t.id !== cur.id).forEach((t) => P().enqueue(t))
    } else await s.playTracks(q.tracks, 0, { shuffle: false })
    const st = P(); if (st.status === 'error') return fail(st.error ?? 'I couldn’t start playback.')
    setDj({ ...wanted, boost: p.boost, startedAt: Date.now(), lastIds: q.tracks.map((t) => t.id) })
    if (web && !p.single && q.matched < target) void radio.fill(wanted, { ticket, target, avoidHeard: p.avoidHeard })
    const more = canWeb && !allowed && !p.single && q.matched < 10 ? ` ${await ask(`Only ${q.matched} saved. Shall I fetch more from YouTube and add them?`, { add: true, count: 15 })}` : ''
    const short = p.single ? '' : web ? ' I’m adding more from YouTube while it plays.' : more ? more : q.matched === 1 ? ` ${noMatch(p.mode, p.language, 1, q.alternatives, all.length, q.nearby)}` : q.matched < 5 ? ` Only ${q.matched} songs in your library fit${q.nearby.length ? `; close matches: ${q.nearby.slice(0, 2).map((t) => cut(t.title, 24)).join(', ')}` : ''}.` : ''
    return ok(`${open ? name : modeLabel(p.mode)} queue ready: ${q.matched} songs from your library${st.current() ? `, starting with ${cut(songInfo(st.current()!).title, 36)}` : ''}.${short}${offlineSkipped ? ` (${offlineSkipped} streamed song${offlineSkipped === 1 ? '' : 's'} skipped — you’re offline.)` : ''}`,
      { data: { count: q.matched, ids: q.tracks.map((t) => t.id), estimated: true }, card: card(`${q.matched} ${modeLabel(p.mode)} match${q.matched === 1 ? '' : 'es'}`, q.tracks.slice(0, 5).map(why(p.mode))) })
  },
  verify: (p, r) => !p.play || p.add || (['playing', 'loading', 'paused'].includes(P().status) && P().queue.length >= 1) || !(r.data as { count: number })?.count,
})
export const setMusicMood = defineAction({
  name: 'setMusicMood', group: 'music', risk: 'low', description: 'Switch the running music session to another mood, or make it more energetic / calmer, without restarting the current song.',
  schema: z.object({ mode: mode.optional(), boost: z.enum(['energetic', 'calmer']).optional(), language: language.optional() }),
  async run(p) {
    const cur = getDj(); const m = p.mode ?? cur?.mode
    if (!m) return fail('There’s no music session to adjust yet. Tell me a mood first, like “mass songs podu”.')
    const keep = P().status === 'playing'
    const r = await generateMusicQueue.run({ mode: m, language: p.language ?? cur?.language, artist: cur?.artist, genre: cur?.genre, boost: p.boost ?? cur?.boost, play: true, add: false, keepCurrent: keep, fresh: false, single: false, avoidHeard: false, online: false })
    return r.ok ? { ...r, message: p.boost ? `Okay — upcoming songs are now ${p.boost === 'energetic' ? 'more energetic' : 'calmer'}${keep ? '; the current song keeps playing' : ''}.` : r.message } : r
  },
})

export const getUpcomingTracks = defineAction({
  name: 'getUpcomingTracks', group: 'music', risk: 'low', description: 'The songs queued after the current one.', schema: z.object({ count: z.number().int().min(1).max(30).default(5) }),
  async run(p) { const s = P(); const up = s.queue.slice(s.index + 1, s.index + 1 + p.count); return up.length ? ok(`Up next: ${up.map((t) => cut(t.title, 30)).join(' → ')}.`, { data: { ids: up.map((t) => t.id) }, card: card('Up next', up.map(line), 'info') }) : ok(s.queue.length ? 'The current song is the last one in the queue.' : 'The queue is empty.', { data: { ids: [] } }) },
})
export const removeFromQueue = defineAction({
  name: 'removeFromQueue', group: 'music', risk: 'normal', description: 'Remove a song from the queue (the current one if no position is given).', schema: z.object({ position: z.number().int().min(1).optional() }),
  async run(p) {
    const s = P(); if (!s.queue.length) return fail('The queue is empty.')
    const i = p.position ? s.index + p.position : s.index; const t = s.queue[i]; if (!t) return fail('There’s no song at that position.')
    const was = s.queue.length
    if (i === s.index) {                                                         // the playing song: move on first, then take it out
      if (s.index + 1 < s.queue.length) await s.next(); else { s.stop(); return ok(`Removed “${cut(t.title, 40)}” — it was the last song, so the music stopped.`, { data: { id: t.id, before: was } }) }
    }
    P().removeFromQueue(P().queue.findIndex((x) => x.id === t.id))
    return ok(`Removed “${cut(t.title, 40)}” from the queue.`, { data: { id: t.id, before: was } })
  },
  verify: (_p, r) => !P().queue.some((x) => x.id === (r.data as { id: string }).id),
})
export const addToQueue = defineAction({
  name: 'addToQueue', group: 'music', risk: 'low', description: 'Add a song from your library to the queue (optionally next).', schema: z.object({ query: z.string().min(1), next: z.boolean().default(false) }),
  async run(p) {
    const t = lib.searchTracks(await lib.listTracks(), p.query)[0]; if (!t) return fail(`I couldn’t find “${p.query}” in your library.`)
    if (P().queue.some((x) => x.id === t.id)) return fail(`“${cut(t.title, 40)}” is already in the queue.`)
    if (t.kind === 'youtube' && !online()) return fail('That song needs internet and you’re offline.')
    if (p.next) P().enqueue(t, true); else P().addToQueue(t); return ok(`${p.next ? 'Playing next' : 'Added to the queue'}: ${cut(t.title, 40)}.`, { data: { id: t.id } })
  },
  verify: (_p, r) => P().queue.some((t) => t.id === (r.data as { id: string }).id),
})
export const reorderQueue = defineAction({
  name: 'reorderQueue', group: 'music', risk: 'normal', description: 'Move an upcoming song to a new place in the queue.', schema: z.object({ from: z.number().int().min(1), to: z.number().int().min(1) }),
  async run(p) { const s = P(); const a = s.index + p.from, b = s.index + p.to; if (!s.queue[a] || !s.queue[b]) return fail('Those positions aren’t in the queue.'); const id = s.queue[a].id; s.moveInQueue(a, b); return ok('Moved it in the queue.', { data: { id, at: b } }) },
  verify: (_p, r) => P().queue[(r.data as { at: number }).at]?.id === (r.data as { id: string }).id,
})
export const shuffleQueue = defineAction({
  name: 'shuffleQueue', group: 'music', risk: 'low', description: 'Turn shuffle on or off.', schema: z.object({ on: z.boolean().default(true) }),
  async run(p) { if (P().shuffle !== p.on) P().toggleShuffle(); return ok(`Shuffle is ${P().shuffle ? 'on' : 'off'}.`) }, verify: (p) => P().shuffle === p.on,
})
export const repeatQueue = defineAction({
  name: 'repeatQueue', group: 'music', risk: 'low', description: 'Set repeat: off, all, or one.', schema: z.object({ mode: z.enum(['off', 'all', 'one']) }),
  async run(p) { for (let i = 0; i < 3 && P().repeat !== p.mode; i++) P().cycleRepeat(); return ok(p.mode === 'one' ? 'Repeating this song.' : p.mode === 'all' ? 'Repeating the whole queue.' : 'Repeat is off.') }, verify: (p) => P().repeat === p.mode,
})
export const seekTrack = defineAction({
  name: 'seekTrack', group: 'music', risk: 'low', description: 'Jump to a position (seconds) in the current song.', schema: z.object({ seconds: z.number().min(0) }),
  async run(p) { if (!P().current()) return fail('Nothing is playing.'); P().seek(p.seconds * 1000); return ok(`Jumped to ${Math.floor(p.seconds / 60)}:${String(Math.floor(p.seconds % 60)).padStart(2, '0')}.`) },
})
export const getCurrentTrack = defineAction({
  name: 'getCurrentTrack', group: 'music', risk: 'low', description: 'The song that is loaded right now.', schema: z.object({}),
  async run() { const c = P().current(); return c ? ok(line(c), { data: { id: c.id } }) : ok('Nothing is loaded.') },
})
export const getPlaybackStatus = defineAction({
  name: 'getPlaybackStatus', group: 'music', risk: 'low', description: 'Playback status: state, song, queue length, repeat/shuffle, sleep timer and mood session.', schema: z.object({}),
  async run() {
    const s = P(); const c = s.current(); const sl = useSleep.getState(); const rem = sl.remainingMs(); const dj = getDj()
    const bits = [c ? `${s.status}: ${cut(c.title, 40)}` : 'nothing loaded', `${Math.max(0, s.queue.length - s.index - 1)} up next`, s.shuffle ? 'shuffle' : '', s.repeat !== 'off' ? `repeat ${s.repeat}` : '', rem !== null ? `sleep in ${fmtRemaining(rem)}` : sl.timer ? `sleep after ${sl.timer.kind === 'track' ? 'this song' : 'the queue'}` : '', dj ? `${modeLabel(dj.mode)} mode` : ''].filter(Boolean)
    return ok(bits.join(' · '), { data: { status: s.status, trackId: c?.id, queue: s.queue.length, sleep: sl.timer, mode: dj?.mode } })
  },
})
export const getListeningHistory = defineAction({
  name: 'getListeningHistory', group: 'music', risk: 'low', description: 'Songs you played recently.', schema: z.object({ limit: z.number().int().min(1).max(30).default(8) }),
  async run(p) { const h = await lib.listHistory(p.limit); return h.length ? ok(`Recently played: ${h.slice(0, 5).map((x) => cut(x.title, 26)).join(', ')}.`, { data: { count: h.length } }) : ok('You haven’t played anything yet.', { data: { count: 0 } }) },
})
export const addToFavourites = defineAction({
  name: 'addToFavourites', group: 'music', risk: 'normal', description: 'Add the playing song (or one found by name) to favourites.', schema: z.object({ query: z.string().optional() }),
  async run(p) { const t = p.query ? lib.searchTracks(await lib.listTracks(), p.query)[0] : P().current(); if (!t) return fail(p.query ? `I couldn’t find “${p.query}”.` : 'Nothing is playing.'); const n = await lib.toggleFavourite(t.id, true); if (!n) return fail('That song no longer exists.'); P().patchTrack(n); return ok(`Added “${cut(n.title, 40)}” to your favourites.`, { data: { id: n.id } }) },
  verify: async (_p, r) => !!(await lib.getTrack((r.data as { id: string }).id))?.favourite,
})
export const createPlaylist = defineAction({
  name: 'createPlaylist', group: 'music', risk: 'normal', description: 'Create a playlist, optionally filled with a mood from your library.', schema: z.object({ name: z.string().min(1).max(60), mode: mode.optional(), language: language.optional(), count: z.number().int().min(1).max(50).default(15) }),
  async run(p) {
    let ids: string[] = []
    if (p.mode) { const { plan: q } = await plan({ mode: p.mode, language: p.language, count: p.count }); if (!q.matched) return fail(noMatch(p.mode, p.language, 0, q.alternatives, 0)); ids = q.tracks.map((t) => t.id) }
    const r = await lib.createPlaylist(p.name, ids); if (!('value' in r) || !r.value) return fail(('error' in r && (r as { error?: string }).error) || 'I couldn’t create that playlist.')
    return ok(`Created playlist “${p.name}”${ids.length ? ` with ${ids.length} songs` : ''}.`, { data: { id: (r.value as { id: string }).id, count: ids.length } })
  },
})

// ------------------------------------------------------------------------------------------------------------ feedback & similar songs
export const markTrackMood = defineAction({
  name: 'markTrackMood', group: 'music', risk: 'normal', description: 'Record that a song is (or is not) right for a mood — saved as your own correction and used for all future queues. If it is playing and not suitable, it is skipped.',
  schema: z.object({ verdict: z.enum(['yes', 'no']), mode: mode.optional(), query: z.string().optional() }),
  async run(p) {
    const t = p.query ? lib.searchTracks(await lib.listTracks(), p.query)[0] : P().current(); if (!t) return fail(p.query ? `I couldn’t find “${p.query}” in your library.` : 'Nothing is playing, so I don’t know which song you mean.')
    const m = p.mode ?? getDj()?.mode ?? classifyMood(t)[0]?.mode; if (!m || m === 'surprise') return fail('Which mood is it not right for? For example “idhu mass song illa”.')
    const fresh = await lib.getTrack(t.id); if (!fresh) return fail('That song no longer exists.')
    await lib.putTrack({ ...fresh, userMoods: { ...(fresh.userMoods ?? {}), [m]: p.verdict } }); const upd = await lib.getTrack(t.id); if (upd) P().patchTrack(upd)
    let extra = ''
    if (p.verdict === 'no') {
      const s = P(); const i = s.queue.findIndex((x) => x.id === t.id)
      if (i >= 0 && i === s.index && s.queue.length > 1) { await s.next(); extra = ' Skipped it.' } else if (i >= 0 && i !== s.index) { s.removeFromQueue(i); extra = ' Removed it from the queue.' }
    }
    return ok(p.verdict === 'no' ? `Noted — “${cut(t.title, 36)}” won’t be picked for ${modeLabel(m)} again.${extra}` : `Noted — “${cut(t.title, 36)}” counts as a ${modeLabel(m)} song from now on.`, { data: { id: t.id, mode: m, verdict: p.verdict } })
  },
  verify: async (_p, r) => { const d = r.data as { id: string; mode: string; verdict: string }; return (await lib.getTrack(d.id))?.userMoods?.[d.mode] === d.verdict },
})
export const playSimilarTracks = defineAction({
  name: 'playSimilarTracks', group: 'music', risk: 'low', description: 'Find songs in your library like the playing one (same artist, language, mood, genre, tempo) and queue them next.',
  schema: z.object({ count: z.number().int().min(1).max(30).default(8), query: z.string().optional() }),
  async run(p) {
    const ref = p.query ? lib.searchTracks(await lib.listTracks(), p.query)[0] : P().current(); if (!ref) return fail(p.query ? `I couldn’t find “${p.query}”.` : 'Nothing is playing, so I have no song to match.')
    const { can } = await candidates(); const s = P(); const have = new Set(s.queue.slice(0, s.index + 1).map((t) => t.id))
    const sim = similarTracks(can, ref, p.count, { exclude: [...have] })
    if (!sim.length) return fail(`I couldn’t find anything in your library that matches “${cut(ref.title, 36)}” — its metadata (artist, language, mood words) shares nothing with your other songs.`)
    const upcoming = new Set(s.queue.slice(s.index + 1).map((t) => t.id)); sim.reverse().forEach((t) => { if (upcoming.has(t.id)) s.removeFromQueue(P().queue.findIndex((x) => x.id === t.id)); P().enqueue(t, true) })
    return ok(`Queued ${sim.length} song${sim.length === 1 ? '' : 's'} like “${cut(ref.title, 30)}” next: ${sim.slice().reverse().slice(0, 3).map((t) => cut(t.title, 24)).join(', ')}.`, { data: { ids: sim.map((t) => t.id) }, card: card(`Like ${cut(ref.title, 24)}`, sim.slice().reverse().slice(0, 5).map(line)) })
  },
  verify: (_p, r) => { const ids = (r.data as { ids: string[] }).ids; const q = P().queue.map((t) => t.id); return ids.every((id) => q.includes(id)) },
})

export const blockTrack = defineAction({
  name: 'blockTrack', group: 'music', risk: 'normal', description: 'Never recommend the playing song (or one found by name) again.', schema: z.object({ query: z.string().optional() }),
  async run(p) {
    const t = p.query ? lib.searchTracks(await lib.listTracks(), p.query)[0] : P().current(); if (!t) return fail('Nothing is playing, so I don’t know which song you mean.')
    const n = await lib.updateTrack(t.id, { blocked: true }); if (!n) return fail('That song no longer exists.'); P().patchTrack(n)
    const s = P(); const i = s.queue.findIndex((x) => x.id === t.id)
    if (i >= 0 && i === s.index) { if (s.queue.length > 1) await s.next(); else s.stop() } else if (i >= 0) s.removeFromQueue(i)
    return ok(`Okay — I won’t recommend “${cut(songInfo(t).title, 36)}” again. It stays in your library.`, { data: { id: t.id } })
  },
  verify: async (_p, r) => !!(await lib.getTrack((r.data as { id: string }).id))?.blocked,
})

// ------------------------------------------------------------------------------------------------------------ sleep timer
const clockMs = (h: number, m: number) => { const d = new Date(); d.setHours(h, m, 0, 0); if (d.getTime() <= Date.now() + 30_000) d.setDate(d.getDate() + 1); return d.getTime() }
export const startSleepTimer = defineAction({
  name: 'startSleepTimer', group: 'music', risk: 'low', description: 'Stop the music after N minutes, at a clock time, after this song, or after the queue. Fades out first. Replaces any existing timer.',
  schema: z.object({ kind: z.enum(['time', 'track', 'queue']).default('time'), minutes: z.number().min(1).max(720).optional(), atHour: z.number().int().min(0).max(23).optional(), atMinute: z.number().int().min(0).max(59).optional() }),
  async run(p) {
    const sl = useSleep.getState()
    if (p.kind === 'time') {
      const endsAt = p.atHour !== undefined ? clockMs(p.atHour, p.atMinute ?? 0) : undefined; if (!endsAt && !p.minutes) return fail('How long should I keep playing — for example “30 minutes”?')
      const t = sl.start('time', p.minutes, { endsAt }); const rem = fmtRemaining((t.endsAt ?? 0) - Date.now())
      return ok(`Sleep timer set — music stops in ${rem}${endsAt ? ` (at ${new Date(endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })})` : ''} with a fade-out. It counts down even when paused.`, { data: { endsAt: t.endsAt }, card: card('Sleep timer', [`Stops in ${rem}`]) })
    }
    if (!P().current()) return fail(p.kind === 'track' ? 'Nothing is playing, so there is no song to stop after.' : 'Nothing is queued yet.')
    sl.start(p.kind); return ok(p.kind === 'track' ? 'I’ll stop after this song.' : 'I’ll stop when the queue finishes.', { data: { kind: p.kind } })
  },
  verify: (p, r) => { const t = useSleep.getState().timer; return !!t && t.kind === p.kind && (p.kind !== 'time' || t.endsAt === (r.data as { endsAt?: number }).endsAt) },
})
export const extendSleepTimer = defineAction({
  name: 'extendSleepTimer', group: 'music', risk: 'low', description: 'Add minutes to the existing sleep timer (never creates a second one).', schema: z.object({ minutes: z.number().min(1).max(720) }),
  async run(p) { if (!useSleep.getState().timer) return fail('There’s no sleep timer running. Say “30 minutes la stop pannidu” to start one.'); const t = useSleep.getState().extend(p.minutes); return t ? ok(`Timer extended by ${p.minutes} min — ${fmtRemaining((t.endsAt ?? 0) - Date.now())} left.`, { data: { endsAt: t.endsAt } }) : fail('I couldn’t extend the timer.') },
  verify: (_p, r) => useSleep.getState().timer?.endsAt === (r.data as { endsAt?: number }).endsAt,
})
export const cancelSleepTimer = defineAction({
  name: 'cancelSleepTimer', group: 'music', risk: 'low', description: 'Cancel the sleep timer.', schema: z.object({}),
  async run() { return useSleep.getState().cancel() ? ok('Sleep timer cancelled.') : fail('There’s no sleep timer running.') }, verify: () => !useSleep.getState().timer,
})

export const MUSIC_DJ_ACTIONS = [analyseAvailableTracks, classifyMusicMood, searchMusicLibrary, generateMusicQueue, setMusicMood, getUpcomingTracks, removeFromQueue, addToQueue, reorderQueue, shuffleQueue, repeatQueue, seekTrack, getCurrentTrack, getPlaybackStatus, getListeningHistory, addToFavourites, createPlaylist, startSleepTimer, extendSleepTimer, cancelSleepTimer, markTrackMood, playSimilarTracks, blockTrack]
