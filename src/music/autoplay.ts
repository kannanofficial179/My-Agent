/**
 * Autoplay, as other players do it: before the queue runs out, similar songs are added after it. Songs from your own
 * library come first; with Web Fetch on, YouTube is searched for more. It never runs while Repeat is on or after you
 * clear the queue, never puts back a song you removed, and never goes ahead of songs you queued yourself.
 */
import type { Track } from '@/db/types'
import { useApp } from '@/store/app'
import { canDiscover, findBatch, useRadio } from './discover'
import * as lib from './library'
import { similarTracks } from './mood'
import { dropped, usePlayer } from './player'
import { findArtist } from './request'

/** Top up when fewer than this many songs are coming, to this many. */
export const LOW = 15
export const AHEAD = 25

const state = () => usePlayer.getState()
const wanted = () => {
  const s = state()
  return !!s.queue[s.index] && !s.cleared && s.repeat === 'off' && (s.status === 'playing' || s.status === 'loading') && s.queue.length - s.index - 1 < LOW
}

async function similar(cur: Track, need: number): Promise<Track[]> {
  const online = typeof navigator === 'undefined' || navigator.onLine !== false
  const have = state().queue
  const all = (await lib.listTracks()).filter((t) => !t.blocked && (t.kind === 'local' || online))
  const out: Track[] = []
  for (const t of similarTracks(all, cur, need * 2, { exclude: [...have.map((x) => x.id), ...dropped] })) {
    if (out.length >= need) break
    if (t.kind !== 'local' || (await lib.hasAudio(t))) out.push(t)
  }
  if (out.length >= need || !useApp.getState().settings.agentAutoFetch || !canDiscover()) return out
  // more by the same composer or artist; a channel's name is not one
  const artist = cur.composer ?? findArtist(`${cur.artist ?? ''} ${cur.title}`)?.name
  const language = (cur.language ?? useApp.getState().settings.musicLanguage) as Parameters<typeof findBatch>[0]['language']
  try {
    const found = (await findBatch({ artist: artist?.split(/,|&/)[0].trim(), language }, 0, [...have, ...out])).tracks
    out.push(...found.filter((t) => !dropped.has(t.id)).slice(0, need - out.length))
  } catch { /* quota or no connection: the library's songs are what there is */ }
  return out
}

export async function topUp(): Promise<number> {
  if (!wanted()) return 0
  const { queueId, queue, index } = state()
  // a radio that is still being prepared fills this queue itself
  const radio = useRadio.getState().radio
  if (radio?.preparing && radio.queueId === queueId) return 0
  const more = await similar(queue[index], AHEAD - (queue.length - index - 1))
  if (state().queueId !== queueId || !wanted()) return 0
  let added = 0
  for (const t of more) if (!state().queue.some((x) => x.id === t.id)) { state().enqueue(t); added++ }
  return added
}

/** Watches the player. Returns how to stop. */
export function installAutoplay(delay = 800): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let busy = false
  let tried = ''
  const look = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const s = state()
      // once per song: a search that found nothing isn't repeated until the music moves on
      const here = `${s.queueId}:${s.queue[s.index]?.id}`
      if (busy || here === tried || !wanted()) return
      busy = true; tried = here
      void topUp().finally(() => { busy = false })
    }, delay)
  }
  const stop = usePlayer.subscribe((s, prev) => {
    if (s.index !== prev.index || s.queueId !== prev.queueId || s.queue.length !== prev.queue.length || s.status !== prev.status || s.repeat !== prev.repeat) look()
  })
  look()
  return () => { stop(); clearTimeout(timer) }
}
