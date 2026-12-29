/**
 * Autoplay, as other players do it: before the queue runs out, songs that keep its feeling are added after it (see flow.ts).
 * Your own library answers at once; with Web Fetch on, the song's Mix then takes over. It never runs while Repeat is on or after
 * you clear the queue, never puts back a song you removed, and never goes ahead of songs you queued yourself. Skipping two of
 * its songs early in a row makes it choose again.
 */
import type { Track } from '@/db/types'
import { useApp } from '@/store/app'
import { canDiscover, findBatch, useRadio } from './discover'
import { arrange, clashes, DANCE, feeling, isCalm, mixOf, mixTrack, nameKey, setAuto, useFlow, type Pool } from './flow'
import * as lib from './library'
import { dropped, usePlayer } from './player'
import { findArtist } from './request'
import { measure } from './rhythm'

/** Top up when fewer than this many songs are coming, to this many. */
export const LOW = 15
export const AHEAD = 25
/** Leaving a song this early says it wasn't right. */
const EARLY = 30_000

const state = () => usePlayer.getState()
const online = () => typeof navigator === 'undefined' || navigator.onLine !== false
const allowed = () => { const s = state(); return !!s.queue[s.index] && !s.cleared && s.repeat === 'off' && useApp.getState().settings.musicAutoplay !== false && (s.status === 'playing' || s.status === 'loading' || s.ranOut) }
const wanted = () => { const s = state(); return allowed() && s.queue.length - s.index - 1 < LOW }

let cold = new Set<string>(), skips = 0
/** The last song you chose yourself: what the flow must stay true to. */
const chosen = () => { const s = state(), auto = new Set(useFlow.getState().auto); return [...s.queue].reverse().find((t) => !auto.has(t.id)) ?? s.queue[s.index] }

/** Files on this device are measured a few at a time, when they are about to matter. */
async function listen(tracks: Track[]): Promise<Track[]> {
  let left = 3
  return Promise.all(tracks.map(async (t) => {
    if (t.kind !== 'local' || t.measured || left-- <= 0) return t
    const file = await lib.getAudioBlob(t).catch(() => null); if (!file) return t
    const r = await measure(file), now = (await lib.getTrack(t.id)) ?? t, next = { ...now, measured: true, ...(r ? { energy: r.energy, bpm: now.bpm ?? r.bpm } : {}) }
    await lib.putTrack(next); return next
  }))
}

/** Puts songs after the queue. `fresh` first takes out the ones the flow had added and that haven't played yet. */
function place(tracks: Track[], fresh: boolean): number {
  const s = state(), auto = useFlow.getState().auto, was = new Set(auto)
  const queue = fresh ? s.queue.filter((t, i) => i <= s.index || !was.has(t.id)) : [...s.queue], have = new Set(queue.map((t) => t.id)), add = tracks.filter((t) => !have.has(t.id)); if (!add.length) return 0
  const next = [...queue, ...add], ids = new Set(next.map((t) => t.id))
  usePlayer.setState({ queue: next }); setAuto([...new Set([...auto.filter((id) => ids.has(id)), ...add.map((t) => t.id)])])
  return add.length
}

export async function topUp(again = false): Promise<number> {
  if (!(again ? allowed() : wanted())) return 0
  const { queueId, queue, index } = state()
  // a radio that is still being prepared fills this queue itself
  const radio = useRadio.getState().radio
  if (radio?.preparing && radio.queueId === queueId) return 0
  const same = () => state().queueId === queueId && allowed()
  const auto = new Set(useFlow.getState().auto), fresh = again || !queue.slice(index + 1).some((t) => auto.has(t.id)), kept = () => { const now = new Set(useFlow.getState().auto); return state().queue.filter((t, i) => !fresh || i <= state().index || !now.has(t.id)) }
  const home = chosen(), cur = queue[index]
  // at first the songs follow the last one you chose; later, the one playing now, unless you are skipping
  const seed = !again && auto.has(cur.id) ? cur : home
  const heard = new Set((await lib.listHistory(40)).map((h) => h.trackId))
  const library = async () => { const l = (await lib.listTracks()).filter((t) => !t.blocked && (t.kind === 'local' || online())), has = await Promise.all(l.map((t) => t.kind !== 'local' || lib.hasAudio(t))); return l.filter((_, i) => has[i]) }
  const all = await library(), fetching = useApp.getState().settings.agentAutoFetch && online()
  let mood = feeling(home); if (!same()) return 0
  useFlow.setState({ busy: true, mood })
  let against: Pool['against']
  const choose = (mixes: Pool['mixes'], tracks = all) => {
    const have = kept(), need = Math.max(0, AHEAD - (have.length - state().index - 1)), o = { queue: have, mood, dropped, heard, cold }
    const out = arrange(seed, { library: tracks, mixes, against }, need, o)
    // the music shouldn't stop for want of a likeness: any other song of yours that doesn't break the feeling
    if (out.length < Math.min(5, need)) { const ids = new Set([...have, ...out].map((t) => t.id)); out.push(...tracks.filter((t) => !ids.has(t.id) && !dropped.has(t.id) && !clashes(mood, t)).sort((a, b) => Number(heard.has(a.id)) - Number(heard.has(b.id))).slice(0, need - out.length)) }
    return out
  }
  try {
    let added = fresh ? place(choose([]), true) : 0; go()
    if (fetching) {
      const homeMix = home.ytVideoId ? await mixOf(home.ytVideoId) : [], moved = seed.id !== home.id
      if (!same()) return added
      mood = feeling(home, homeMix); useFlow.setState({ mood })
      const mixes = [{ songs: homeMix, weight: 1 }]
      // the first songs are there after one Mix; the Mixes of its nearest songs then tell what really belongs with it
      if (fresh && homeMix.length) { added = place(choose(mixes), true) || added; go() }
      const dance = homeMix.length ? await mixOf(DANCE) : []; if (isCalm(mood, homeMix, dance)) against = dance
      const loud = new Set(against?.map(nameKey))
      const near = homeMix.filter((m) => !dropped.has(`yt-${m.id}`) && !loud.has(nameKey(m)) && !clashes(mood, mixTrack(m))).slice(0, 3)
      for (const m of near) mixes.push({ songs: await mixOf(m.id), weight: 0.5 })
      if (moved && seed.ytVideoId) mixes.push({ songs: await mixOf(seed.ytVideoId), weight: 0.5 })
      if (!same()) return added
      const songs = choose(mixes)
      if (songs.length < AHEAD / 2 && canDiscover()) {
        // more by the same composer or artist, in the same mood; a channel's name is not an artist
        const artist = seed.composer ?? findArtist(`${seed.artist ?? ''} ${seed.title}`)?.name, language = (seed.language ?? useApp.getState().settings.musicLanguage) as Parameters<typeof findBatch>[0]['language']
        try { songs.push(...(await findBatch({ artist: artist?.split(/,|&/)[0].trim(), language, mode: mood ?? undefined }, 0, [...kept(), ...songs])).tracks.filter((t) => !dropped.has(t.id) && !clashes(mood, t)).slice(0, AHEAD - songs.length)) } catch { /* quota or no connection: what was found is what there is */ }
        if (!same()) return added
      }
      if (songs.length) { const n = place(songs, fresh); added = fresh ? n : added + n }
    } else if (!fresh) added = place(choose([]), false)
    go()
    // the tempo of your own files, ready for the next choice
    void listen([seed, ...state().queue.slice(state().index, state().index + 4)].filter((t, i, l) => l.findIndex((x) => x.id === t.id) === i)).catch(() => undefined)
    return added
  } finally { useFlow.setState({ busy: false }) }
  /** The last song ended, or you pressed Next, while the songs were still being found. */
  function go() { const s = state(); if (s.queueId === queueId && s.ranOut && s.queue[s.index + 1]) void s.jumpTo(s.index + 1) }
}

/** "More like this": from here on, only songs that go with this one. The song playing now isn't interrupted for itself. */
export async function flowFrom(t: Track) {
  const s = state(); cold = new Set(); skips = 0
  if (s.queue[s.index]?.id !== t.id) { setAuto([]); await s.playTracks([t], 0, { shuffle: false }); return }
  usePlayer.setState({ queue: s.queue.slice(0, s.index + 1), cleared: false, repeat: 'off' }); setAuto(useFlow.getState().auto.filter((id) => id !== t.id))
  if (s.status === 'paused') await s.play()
  await topUp(true)
}
/** A song tapped in the library starts its flow; with Autoplay off, the list goes on from it as before. */
export const playFromList = (list: Track[], index: number) => (useApp.getState().settings.musicAutoplay !== false && state().repeat === 'off' ? flowFrom(list[index]) : state().playTracks(list, index))

/** Watches the player. Returns how to stop. */
export function installAutoplay(delay = 800): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let busy = false, tried = '', again = false
  const look = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const s = state()
      // once per song: a search that found nothing isn't repeated until the music moves on
      const here = `${s.queueId}:${s.queue[s.index]?.id}`
      if (busy || (!again && (here === tried || !wanted()))) return
      const redo = again; again = false; busy = true; tried = here
      void topUp(redo).catch(() => 0).finally(() => { busy = false; if (`${state().queueId}:${state().queue[state().index]?.id}` !== here || again) look() })
    }, delay)
  }
  const stop = usePlayer.subscribe((s, prev) => {
    if (s.queueId !== prev.queueId) { cold = new Set(); skips = 0; setAuto([]); useFlow.setState({ mood: null }) }
    else if (s.index === prev.index + 1) {
      const left = prev.queue[prev.index]
      if (left && prev.status !== 'error' && prev.position < EARLY && (!prev.duration || prev.duration > 2 * EARLY)) {
        if (useFlow.getState().auto.includes(left.id)) { dropped.add(left.id); if (left.artist) cold.add(left.artist.toLowerCase()); if (++skips >= 2) { skips = 0; again = true; look() } }
      } else skips = 0
    }
    if (s.index !== prev.index || s.queueId !== prev.queueId || s.queue.length !== prev.queue.length || s.status !== prev.status || s.repeat !== prev.repeat || s.ranOut !== prev.ranOut) look()
  })
  const settings = useApp.subscribe((s, prev) => { if (s.settings.musicAutoplay !== prev.settings.musicAutoplay || s.settings.agentAutoFetch !== prev.settings.agentAutoFetch) { tried = ''; look() } })
  look()
  return () => { stop(); settings(); clearTimeout(timer) }
}
