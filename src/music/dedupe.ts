/**
 * One playlist per film or artist. Copies can arrive from another device or an earlier version under a different id;
 * they are folded into one, keeping every song, favourite and removal. The copy kept is chosen the same way on every
 * device, so syncing settles instead of bringing the others back.
 */
import type { Playlist, SoundtrackEntry } from '@/db/types'
import { getDb } from '@/db/db'
import { collectionId, nameKey, songKeyOf } from './catalogue'
import { coverOf, keepCover } from './cover'
import * as lib from './library'

const songs = (p: Playlist) => (p.expected ?? []).map((e) => songKeyOf(e.title)).sort().join()
/** Same article, or the same film name with the same songs (two different films can share a name). */
function same(a: Playlist, b: Playlist) {
  if (!a.kind || a.kind !== b.kind) return false
  if (a.kind !== 'movie') return !!a.entity && nameKey(a.entity) === nameKey(b.entity ?? '')
  if (a.wiki && a.wiki === b.wiki) return true
  return !!a.entity && nameKey(a.entity) === nameKey(b.entity ?? '') && !!songs(a) && songs(a) === songs(b)
}
const proper = (p: Playlist) => p.id === collectionId(p.kind!, (p.kind === 'movie' ? p.wiki : p.entity) ?? '')
// one you made first, then the standard id, then the oldest
const rank = (a: Playlist, b: Playlist) => Number(!!a.auto) - Number(!!b.auto) || Number(proper(b)) - Number(proper(a)) || a.createdAt - b.createdAt || a.id.localeCompare(b.id)

function fold(keep: Playlist, extra: Playlist): Playlist {
  const removed = [...new Set([...(keep.removed ?? []), ...(extra.removed ?? [])])]
  const entries = new Map((keep.expected ?? []).map((e) => [`${songKeyOf(e.title)}`, e]))
  for (const e of extra.expected ?? []) {
    const k = songKeyOf(e.title); const had = entries.get(k)
    if (!had) entries.set(k, e)
    else if (!had.trackId && e.trackId) entries.set(k, { ...had, trackId: e.trackId, status: e.status, reason: e.reason, checkedAt: e.checkedAt })
  }
  const expected: SoundtrackEntry[] = [...entries.values()]
  return {
    ...keepCover({ ...extra, ...keep }, coverOf(keep) ? keep : extra),
    trackIds: [...new Set([...keep.trackIds, ...extra.trackIds])].filter((id) => !removed.includes(id)),
    ...(removed.length ? { removed } : {}),
    ...(expected.length ? { expected } : {}),
    favourite: keep.favourite || extra.favourite,
    updatedAt: Math.max(keep.updatedAt, extra.updatedAt),
  }
}

/** Collections that are copies of each other, the one to keep first. */
export async function duplicateGroups(): Promise<Playlist[][]> {
  const groups: Playlist[][] = []
  for (const p of (await lib.listPlaylists()).filter((x) => x.kind).sort(rank)) {
    const group = groups.find((g) => same(g[0], p))
    if (group) group.push(p); else groups.push([p])
  }
  return groups.filter((g) => g.length > 1)
}

let job: Promise<number> | null = null
/** Folds duplicate collections together and returns how many copies went. Your own plain playlists are never touched. */
export function mergeDuplicates(): Promise<number> {
  return (job ??= (async () => {
    let gone = 0
    for (const [keep, ...rest] of await duplicateGroups()) {
      const db = await getDb()
      await db.put('playlists', rest.reduce(fold, keep))
      for (const p of rest) { await db.delete('playlists', p.id); gone++ }          // not "deleted by you": the film stays collected
    }
    if (gone) lib.notifyLibrary()
    return gone
  })().finally(() => { job = null }))
}
