/** Which stored picture counts as a playlist's cover, and the one rule that a found cover is never lost. */
import type { Playlist } from '@/db/types'

type Art = NonNullable<Playlist['art']>
/** The picture to show, or nothing (the app then draws its own titled cover). Song thumbnails never qualify. */
export function coverOf(p: Pick<Playlist, 'kind' | 'art'>): Art | undefined {
  const a = p.art
  if (!a?.license || /ytimg\.com/.test(a.url)) return undefined
  // a film needs a poster: some other free photo from its article is not one
  return p.kind !== 'movie' || a.provider ? a : undefined
}

/**
 * `next` is about to replace `before`. Whoever writes it — the collection builder working from an older copy, another
 * device, a merge — a cover that was found stays unless the new record brings a real one of its own.
 */
export function keepCover<T extends Pick<Playlist, 'kind' | 'art'>>(next: T, before: Pick<Playlist, 'kind' | 'art'> | undefined): T {
  const had = before && coverOf(before)
  return had && !coverOf(next) ? { ...next, art: had } : next
}
