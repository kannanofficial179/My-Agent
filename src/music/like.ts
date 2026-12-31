import type { Track } from '@/db/types'
import * as lib from './library'
import { usePlayer } from './player'

/** Likes or unlikes a song, everywhere at once. A song that was only found online joins the library when it is liked. */
export async function likeTrack(t: Track): Promise<Track | null> {
  if (!(await lib.getTrack(t.id))) await lib.putTrack({ ...t, discovered: undefined, favourite: false, addedAt: Date.now() })
  const n = await lib.toggleFavourite(t.id)
  if (n) usePlayer.getState().patchTrack(n)
  return n
}
