import { useEffect, useState } from 'react'

const WIDE = 16 / 9
const known = new Map<string, number>()

/**
 * How wide a YouTube video is for its height: 0.56 for one filmed upright, 1.78 for an ordinary one. The player doesn't say,
 * and its usual pictures are always 16:9, but YouTube also keeps a picture in the video's own shape. Until that is known, or
 * when there is none (the answer is then a 120-wide stand-in), the video counts as an ordinary one.
 */
export function useShape(youtubeId?: string): number {
  const [, seen] = useState(0)
  useEffect(() => {
    if (!youtubeId || known.has(youtubeId)) return
    let gone = false; const img = new Image()
    img.onload = () => { known.set(youtubeId, img.naturalWidth > 120 && img.naturalHeight ? img.naturalWidth / img.naturalHeight : WIDE); if (!gone) seen((n) => n + 1) }
    img.src = ownPicture(youtubeId)
    return () => { gone = true }
  }, [youtubeId])
  return (youtubeId && known.get(youtubeId)) || WIDE
}
export const ownPicture = (youtubeId: string) => `https://i.ytimg.com/vi/${youtubeId}/oar2.jpg`
