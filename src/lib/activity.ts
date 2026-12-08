import { getDb, dayKey } from '@/db/db'
import type { ActivityDay, ActivityKind } from '@/db/types'
import { usePlayer } from '@/music/player'
import { listCollections } from '@/streaming/library'
import { useVideo } from '@/streaming/player'

/**
 * The one place listening and watching time is counted: only while a player reports "playing", measured on the clock,
 * so pauses, buffering and skipped parts add nothing.
 */
interface Item { id: string; title: string; kind: ActivityKind }
const FLUSH_MS = 15_000
/** A longer silent gap means the device slept; background timers still fire at least once a minute. */
const MAX_GAP_MS = 90_000

let live: { music?: { item: Item; since: number }; video?: { item: Item; since: number } } = {}
let chain: Promise<unknown> = Promise.resolve()

async function add(item: Item, ms: number) {
  const db = await getDb(); const day = dayKey()
  const row: ActivityDay = (await db.get('activity', day)) ?? { day, music: 0, movie: 0, serial: 0, other: 0, items: {} }
  row[item.kind] += ms
  row.items[item.id] = { title: item.title, kind: item.kind, ms: (row.items[item.id]?.ms ?? 0) + ms }
  await db.put('activity', row)
}
const record = (item: Item, ms: number) => (chain = chain.then(() => add(item, ms)).catch(() => { /* analytics never break playback */ }))

function settle(slot: 'music' | 'video', next: Item | null, now = Date.now()) {
  const cur = live[slot]
  if (cur) { const ms = Math.min(now - cur.since, MAX_GAP_MS); if (ms > 0) void record(cur.item, ms) }
  live[slot] = next ? { item: next, since: now } : undefined
}

function musicItem(): Item | null {
  const s = usePlayer.getState(); const t = s.queue[s.index]
  return s.status === 'playing' && t ? { id: t.id, title: t.title, kind: 'music' } : null
}
let videoKind: { id: string; kind: ActivityKind } | null = null
function videoItem(): Item | null {
  const s = useVideo.getState(); const v = s.video
  if (s.status !== 'playing' || !v) return null
  if (videoKind?.id !== v.id) {
    videoKind = { id: v.id, kind: v.category }
    if (v.category === 'other') void listCollections().then((all) => { const c = all.find((x) => (x.type === 'movie' || x.type === 'serial') && x.items.some((i) => i.videoId === v.id)); if (c && videoKind?.id === v.id) { videoKind.kind = c.type as ActivityKind; if (live.video?.item.id === v.id) live.video.item.kind = videoKind.kind } })
  }
  return { id: v.id, title: v.title, kind: videoKind.kind }
}

/** Save what has played so far (also used by the Progress page so today is current). */
export function flushActivity() { settle('music', musicItem()); settle('video', videoItem()); return chain }
export async function listActivity(): Promise<ActivityDay[]> { await flushActivity(); return (await getDb()).getAll('activity') }

let started = false
export function startActivityTracking() {
  if (started) return
  started = true
  usePlayer.subscribe((s, p) => { if (s.status !== p.status || s.queue[s.index]?.id !== p.queue[p.index]?.id) settle('music', musicItem()) })
  useVideo.subscribe((s, p) => { if (s.status !== p.status || s.video?.id !== p.video?.id) settle('video', videoItem()) })
  setInterval(() => void flushActivity(), FLUSH_MS)
  window.addEventListener('pagehide', () => void flushActivity())
}
