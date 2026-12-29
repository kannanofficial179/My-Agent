/**
 * Previous and Next, as on YouTube: inside a queue they move along it. Otherwise Next plays the first of "what to watch next"
 * and Previous returns to the video you came from, or to the start when this was the first.
 */
import type { Video } from '@/db/types'
import * as lib from './library'
import * as p from './player'
import { getSearchKey } from './search'
import { relatedVideos } from './upNext'

/** Saved videos, those sharing the most words with this one first. */
export function fromLibrary(video: Video, saved: Video[]): Video[] {
  const words = (v: Video) => new Set(`${v.title} ${v.channel ?? ''}`.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2))
  const mine = words(video)
  return saved.filter((v) => v.id !== video.id && !v.blocked)
    .map((v) => ({ v, score: [...words(v)].filter((w) => mine.has(w)).length }))
    .sort((a, b) => b.score - a.score).map(({ v }) => v)
}

/** False when there is nothing to go to. */
export async function goTo(by: 1 | -1): Promise<boolean> {
  const now = p.useVideo.getState(), video = now.video; if (!video) return false
  if (await p.step(by)) return true
  if (by < 0) {
    const back = [...now.past].reverse().find((x) => x.id !== video.id && !now.queue.includes(x.id))
    if (back && (await p.openVideo(back.id, { autoplay: true, queue: back.queue, collectionId: back.collectionId, back: true }))) return true
    p.seek(0); return true
  }
  const saved = await lib.listVideos(), been = new Set([video.id, ...now.past.map((x) => x.id)]), tubes = new Set(saved.filter((v) => been.has(v.id)).map((v) => v.youtubeVideoId))
  let id: string | undefined
  if (getSearchKey() && video.youtubeVideoId) {
    const found = await relatedVideos({ youtubeVideoId: video.youtubeVideoId, title: video.title, channel: video.channel, durationSec: video.durationSec }, { saved, history: await lib.listHistory().catch(() => []) }).catch(() => null)
    const pick = found?.items.find((r) => r.id !== video.youtubeVideoId && !tubes.has(r.id)); if (pick) id = (await lib.saveResult(pick)).id
  }
  id ??= fromLibrary(video, saved).find((v) => !been.has(v.id))?.id ?? fromLibrary(video, saved)[0]?.id
  // another video was opened while this was being looked up
  if (!id || p.useVideo.getState().video?.id !== video.id) return p.useVideo.getState().video?.id !== video.id
  return !!(await p.openVideo(id, { autoplay: true }))
}
