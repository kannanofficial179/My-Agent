/** Where a video can be played from and where it may be saved. One place decides, for the screens, the download manager and Bobo alike. */
import type { OfflineVideo, Video } from '@/db/types'
import { useAuth } from '@/lib/auth'
import { firebaseConfigured } from '@/lib/firebase'
import { inspect } from '@/cloud/logic'
import { urlOf, useCloud } from '@/cloud/store'
import type { CloudFile } from '@/cloud/types'
import { blobOf } from './offline'

/** Files picked in this visit. A browser can't reopen a file by itself later, so this empties when Hobbay is closed. */
const picked = new Map<string, File>()
export const keepFile = (id: string, f: File) => { picked.set(id, f) }
export const pickedFile = (id: string) => picked.get(id)
export const forgetFile = (id: string) => { picked.delete(id) }

export const isYouTube = (v: Pick<Video, 'youtubeVideoId'>) => !!v.youtubeVideoId
export const YT_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com|ytimg\.com)$/i
export const NOT_SUPPORTED = 'Offline download isn’t supported for this video source.'
export const cloudFile = (v: Pick<Video, 'cloudId'>): CloudFile | undefined => (v.cloudId ? useCloud.getState().files.find((f) => f.id === v.cloudId && !f.trashedAt) : undefined)
/** A copy that belongs to another account is never used or shown. */
export const mine = (r: { owner: string }) => !r.owner || r.owner === useAuth.getState().user?.uid

export type Answer = { ok: true; why?: undefined } | { ok: false; why: string }
const yes: Answer = { ok: true }, no = (why: string): Answer => ({ ok: false, why })

/** Whether the video itself may be copied to this device. */
export function canDownload(v: Video): Answer {
  if (isYouTube(v)) return no(NOT_SUPPORTED)
  if (pickedFile(v.id) || cloudFile(v)) return yes
  if (v.source === 'link') return yes                          // only ever saved after the person said they may download it
  if (v.source === 'cloud' || v.cloudId) return no(useAuth.getState().user ? 'Your cloud library isn’t loaded yet, or this video was deleted there.' : 'Sign in to download your cloud videos.')
  return no('Choose the file again first: a browser can’t reopen it by itself.')
}
/** Whether it may be saved to the person's own cloud. */
export function canUpload(v: Video, copy?: OfflineVideo): Answer {
  if (isYouTube(v)) return no('This video source can’t be saved to your cloud.')
  if (cloudFile(v)) return no('Already in My Cloud.')
  if (!firebaseConfigured) return no('My Cloud isn’t available in this copy of Hobbay.')
  if (!useAuth.getState().user) return no('Sign in to save videos to My Cloud.')
  const { service } = useCloud.getState(); if (service === 'missing' || service === 'blocked') return no('My Cloud isn’t ready to store files yet. Please try again later.')
  if (!navigator.onLine) return no('You’re offline. Saving to My Cloud needs the internet.')
  const file = pickedFile(v.id), done = copy?.status === 'completed' && mine(copy) ? copy : undefined
  if (!file && !done) return no(v.source === 'link' ? 'Download it to this device first, then save that copy to My Cloud.' : 'Choose the file again first: a browser can’t reopen it by itself.')
  const r = inspect(file ?? { name: done!.name, type: done!.mime, size: done!.size }); return 'error' in r ? no(r.error) : yes
}

export type Place = 'offline' | 'file' | 'cloud' | 'link'
export const PLACE: Record<Place, string> = { offline: 'Offline copy on this device', file: 'From this device', cloud: 'From My Cloud', link: 'From its link' }
/** The best place to play from: the stored copy first, so it also works without the internet. */
export function placeOf(v: Video, copy?: OfflineVideo): Place | null {
  if (isYouTube(v)) return null
  if (copy?.status === 'completed' && mine(copy)) return 'offline'
  if (pickedFile(v.id)) return 'file'
  if (cloudFile(v)) return 'cloud'
  return v.source === 'link' ? 'link' : null
}
/** What stops it from playing now, in words; null when it can play. */
export function cannotPlay(v: Video, copy?: OfflineVideo): string | null {
  if (isYouTube(v)) return null
  const at = placeOf(v, copy)
  if (at === 'offline' || at === 'file') return null
  if (!navigator.onLine) return at === 'cloud' || v.cloudId ? 'This video is only in My Cloud, so it needs the internet. Download it to this device to watch it offline.' : at === 'link' ? 'This video plays from its link, so it needs the internet. Download it to watch it offline.' : 'The file has to be chosen again before it can play.'
  if (at) return null
  if (v.source === 'cloud' || v.cloudId) return useAuth.getState().user ? (useCloud.getState().status === 'ready' ? 'This video is no longer in My Cloud.' : 'Your cloud library is still loading. Try again in a moment.') : 'Sign in to play your cloud videos.'
  return 'This file isn’t kept in Hobbay. Choose it again to play it, or download it to this device so it stays.'
}
/** The address and, where the bytes are here, the file. Call `free` when done. */
export async function open(v: Video, copy: OfflineVideo | undefined, fresh = false): Promise<{ url: string; blob?: Blob; place: Place; free: () => void }> {
  const stop = cannotPlay(v, copy); if (stop) throw new Error(stop)
  const place = placeOf(v, copy)!, blob = place === 'offline' ? await blobOf(copy!) : place === 'file' ? pickedFile(v.id) : undefined
  if (blob) {
    try { await blob.slice(0, 1).arrayBuffer() } catch { forgetFile(v.id); throw new Error('This file can’t be read any more. It was moved, changed or deleted on your device. Choose it again.') }
    const url = URL.createObjectURL(blob); return { url, blob, place, free: () => URL.revokeObjectURL(url) }
  }
  return { url: place === 'cloud' ? await urlOf(cloudFile(v)!.path, fresh) : v.sourceUrl, place, free: () => undefined }
}
