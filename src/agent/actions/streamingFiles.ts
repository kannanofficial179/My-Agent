/** Bobo's hands on downloads and the person's own videos. The same services the Streaming screens use decide and do; nothing is called done before it is. */
import { z } from 'zod'
import type { Video } from '@/db/types'
import { useApp } from '@/store/app'
import { useAuth } from '@/lib/auth'
import { ALLOWANCE, bytes, usageOf } from '@/cloud/logic'
import { loaded, useCloud } from '@/cloud/store'
import { explain } from '@/cloud/fb'
import { uploadsEnded } from '@/cloud/uploads'
import * as lib from '@/streaming/library'
import * as player from '@/streaming/player'
import { copyOf, deleteCopy, downloadEnded, downloadVideo, loadOffline, useOffline } from '@/streaming/downloads'
import { SPARE, space } from '@/streaming/offline'
import { canDownload, cannotPlay, canUpload, isYouTube, mine, NOT_SUPPORTED } from '@/streaming/source'
import { sheetVideo } from '@/streaming/sheets'
import { claim } from '@/music/discover'
import { usePlayer } from '@/music/player'
import { setActivity, setPart, turnSignal } from '../activity'
import { go } from '../nav'
import { setListed } from '@/streaming/listed'
import { defineAction, fail, ok, type ActionResult } from './types'

const OFF = 'Streaming is switched off. Turn it on in Settings → Modules.'
const which = z.object({ query: z.string().max(120).optional() })
const card = (title: string, lines: string[], tone: 'info' | 'ok' = 'info') => ({ kind: 'streaming', title, lines, link: '/streaming?tab=downloads', tone })
const guard = (run: () => Promise<ActionResult>) => async () => { if (!useApp.getState().settings.streamingEnabled) return fail(OFF); try { await libraryReady(); return await run() } catch (e) { return fail(explain(e)) } }

/** The copies on this device, and the account's cloud videos where there is one to ask. A slow connection doesn't hold up the rest. */
export async function libraryReady() {
  await loadOffline()
  if (useAuth.getState().user && navigator.onLine && useCloud.getState().status !== 'ready') await Promise.race([loaded().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))])
}
/** The video meant by "this": the open one, the one whose menu or details are on screen, else the last watched. */
export async function thisVideo(): Promise<Video | undefined> {
  const open = player.useVideo.getState().video; if (open) return lib.getVideo(open.id)
  const id = sheetVideo(), v = id && await lib.getVideo(id); if (v) return v
  const [last] = await lib.listHistory(); return last ? lib.getVideo(last.videoId) : undefined
}
async function find(query?: string): Promise<Video | string> {
  if (!query) return (await thisVideo()) ?? 'Open a video first, or tell me its name.'
  const hits = lib.searchLibrary(await lib.listVideos(), await lib.listCollections(), query)
  return hits.length === 1 ? hits[0] : hits.length ? `Which one: ${hits.slice(0, 5).map((v) => v.title).join(', ')}?` : `No saved video matches “${query}”.`
}

/** Opens a file video and waits for the player itself to say how it went. */
export async function playFile(v: Video, o: Parameters<typeof player.openVideo>[1] = {}): Promise<ActionResult> {
  await loadOffline(); const stop = cannotPlay(v, copyOf(v.id)); if (stop) return fail(stop)
  claim(); usePlayer.getState().pause()
  if (!await go('/streaming')) return fail('I couldn’t open Streaming.')
  const r = await player.openVideo(v.id, { ...o, autoplay: true }); if (!r) return fail('That video is no longer in your library.')
  const s = await new Promise<ReturnType<typeof player.useVideo.getState>>((yes) => { const look = () => { const x = player.useVideo.getState(); if (x.video?.id !== v.id || x.status === 'playing' || x.status === 'error' || x.status === 'paused') { un(); clearTimeout(t); yes(x) } }, t = setTimeout(() => { un(); yes(player.useVideo.getState()) }, 10_000), un = player.useVideo.subscribe(look); look() })
  const at = Math.floor(r.from), from = at > 3 ? ` from ${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}, where you left it` : ''
  return s.status === 'playing' ? ok(`Playing “${v.title}”${from}${player.playingOffline() ? ', from the copy on this device' : ''}.`) : s.status === 'error' ? fail(s.error ?? 'The video couldn’t be played.') : ok(`“${v.title}” is open${from}. Press play to start it.`)
}

export const STREAMING_FILE_ACTIONS = [
  defineAction({ name: 'downloadStreamingVideo', group: 'application', risk: 'normal', description: 'Save one of the person’s own or authorised videos to this device for watching offline. YouTube videos can’t be downloaded.', schema: which, run: (p) => guard(async () => {
    const v = await find(p.query); if (typeof v === 'string') return fail(v)
    if (isYouTube(v)) return fail(`${NOT_SUPPORTED} “${v.title}” is a YouTube video. I can add it to My List instead.`)
    const had = copyOf(v.id); if (had?.status === 'completed') return ok(`“${v.title}” is already on this device (${bytes(had.size)}), ready to watch offline.`)
    const can = canDownload(v); if (!can.ok) return fail(can.why)
    const r = await downloadVideo(v); if (!r.ok) return fail(r.error!)
    const end = await downloadEnded(v.id, (x) => { setActivity(x.status === 'checking' ? 'Checking the copy on this device' : `Downloading ${v.title}: ${bytes(x.got)}${x.size ? ` of ${bytes(x.size)}` : ''}`, { type: 'video-download', stage: 'EXECUTING', done: 'Downloaded the video' }); setPart(x.size ? x.got / x.size : null) }, turnSignal())
    if (end?.status === 'completed') return ok(`Downloaded “${v.title}” (${bytes(end.size)}). You can watch it here without the internet.`, { card: card('On this device', [`${v.title} · ${bytes(end.size)}`], 'ok') })
    if (end?.status === 'paused') return fail(end.why === 'wifi' ? 'It’s waiting for Wi‑Fi. It will carry on by itself.' : end.why === 'network' ? `The connection was lost after ${bytes(end.got)}. It will carry on when the internet is back.` : `The download is paused at ${bytes(end.got)}. You can resume it under Downloads.`)
    return fail(end?.error ?? 'The download was cancelled.')
  })() }),
  defineAction({ name: 'saveStreamingVideoToCloud', group: 'application', risk: 'normal', description: 'Send one of the person’s own videos to their private cloud.', schema: which, run: (p) => guard(async () => {
    const v = await find(p.query); if (typeof v === 'string') return fail(v)
    const can = canUpload(v, copyOf(v.id)); if (!can.ok) return can.why.startsWith('Already') ? ok(`“${v.title}” is already in your cloud.`) : fail(can.why)
    const id = await lib.saveToCloud(v), [end] = await uploadsEnded([id], ([u]) => { if (!u) return; setActivity(`Sending ${v.title} to your cloud: ${bytes(u.sent)} of ${bytes(u.size)}`, { type: 'cloud-upload', stage: 'EXECUTING', done: 'Saved the video to your cloud' }); setPart(u.size ? u.sent / u.size : null) }, turnSignal())
    return end?.status === 'completed' ? ok(`Saved “${v.title}” (${bytes(end.size)}) to your cloud. Only your account can open it.`) : fail(end?.error || 'The upload was cancelled, so it isn’t in your cloud.')
  })() }),
  defineAction({ name: 'showDownloadedVideos', group: 'application', risk: 'low', description: 'Show the videos kept on this device for watching offline.', schema: z.object({ category: z.enum(['movie', 'serial']).optional() }), run: (p) => guard(async () => {
    const l = (await lib.listVideos()).filter((v) => copyOf(v.id)?.status === 'completed' && mine(copyOf(v.id)!) && (!p.category || v.category === p.category)), word = p.category ?? 'video'
    if (!await go('/streaming?tab=downloads')) return fail('I couldn’t open Downloads.')
    setListed(l.map((v) => v.id))
    return l.length ? ok(`You have ${l.length} downloaded ${word}${l.length === 1 ? '' : 's'}.`, { data: { count: l.length }, card: card('On this device', l.slice(0, 8).map((v, i) => `${i + 1}. ${v.title} · ${bytes(copyOf(v.id)!.size)}`)) }) : ok(`You have no downloaded ${word}s on this device yet.`)
  })() }),
  defineAction({ name: 'playDownloadedVideos', group: 'application', risk: 'low', description: 'Play the videos kept on this device, carrying on where one was left.', schema: which, run: (p) => guard(async () => {
    const all = (await lib.listVideos()).filter((v) => copyOf(v.id)?.status === 'completed' && mine(copyOf(v.id)!)), l = p.query ? lib.searchLibrary(all, await lib.listCollections(), p.query) : all
    if (!l.length) return fail(p.query ? `No downloaded video matches “${p.query}”.` : 'You have no downloaded videos on this device yet.')
    const left = lib.unfinished(await lib.listHistory()).find((e) => l.some((v) => v.id === e.videoId)), v = l.find((x) => x.id === left?.videoId) ?? l[0]
    return playFile(v, { queue: l.map((x) => x.id) })
  })() }),
  defineAction({ name: 'getStreamingStorage', group: 'application', risk: 'low', description: 'Say how much space downloaded videos use, how much is left on this device, and in the person’s cloud.', schema: z.object({}), run: () => guard(async () => {
    const s = await space(), l = useOffline.getState().list.filter(mine), got = l.reduce((n, r) => n + r.got, 0), c = useCloud.getState()
    const here = s.free === null ? 'This browser doesn’t say how much space is left on this device.' : `The browser offers up to ${bytes(Math.max(0, s.free - SPARE))} more for downloads on this device.`
    return ok(`${here} Your downloaded videos use ${bytes(got)}.${c.status === 'ready' ? ` My Cloud has ${bytes(Math.max(0, ALLOWANCE - usageOf(c.files).total))} of ${bytes(ALLOWANCE)} left.` : ''}`)
  })() }),
  defineAction({ name: 'deleteDownloadedCopy', group: 'application', risk: 'high', description: 'Delete the copy of a video kept on this device. The original file and the cloud copy stay.', schema: which, confirmText: (p) => `Delete the downloaded copy of ${p.query ? `“${p.query}”` : `“${named() ?? 'this video'}”`} from this device? The original stays where it is.`, run: (p) => guard(async () => {
    const v = await find(p.query); if (typeof v === 'string') return fail(v)
    const r = copyOf(v.id); if (!r) return fail(`“${v.title}” has no copy on this device.`)
    if (player.useVideo.getState().video?.id === v.id) player.stop()
    await deleteCopy(v.id); return copyOf(v.id) ? fail('The copy couldn’t be deleted.') : ok(`Deleted the copy of “${v.title}”, which frees ${bytes(r.got)}. The original wasn’t touched.`)
  })() }),
]
const named = () => { const o = player.useVideo.getState().video; if (o) return o.title; const id = sheetVideo(); return id ? copyOf(id)?.title : undefined }
