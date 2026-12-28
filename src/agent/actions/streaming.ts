import { z } from 'zod'
import type { Video, VideoCategory, VideoCollection } from '@/db/types'
import * as lib from '@/streaming/library'
import * as player from '@/streaming/player'
import { useApp } from '@/store/app'
import { usePlayer } from '@/music/player'
import { claim } from '@/music/discover'
import { getSearchKey, search } from '@/streaming/search'
import { listedAt, setListed } from '@/streaming/listed'
import { isYouTube } from '@/streaming/source'
import { libraryReady, playFile, thisVideo } from './streamingFiles'
import { currentPath, go } from '../nav'
import { defineAction, fail, ok, type ActionResult } from './types'

const OFF = 'Streaming is switched off. Turn it on in Settings → Modules.'
const clock = (s: number) => { const t = Math.floor(s); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}` }
const card = (title: string, lines: string[]) => ({ kind: 'streaming', title, lines, link: '/streaming', tone: 'info' as const })
const show = (videos: Video[]) => { setListed(videos.map((v) => v.id)); return videos.slice(0, 8).map((v, i) => `${i + 1}. ${v.title}`) }
const quietMusic = () => { claim(); usePlayer.getState().pause() }     // also drops a music search still in flight

/** Search results are shown for the user to choose from; nothing is reported as playing. */
async function findVideos(query: string): Promise<ActionResult> {
  quietMusic()
  await go(`/streaming?q=${encodeURIComponent(query)}`)
  if (!getSearchKey()) return fail('Searching YouTube for videos needs your API key: add it in Settings → Modules.')
  try {
    const found = (await search(query, { type: 'video' })).items.filter((i) => i.embeddable !== false)
    if (!found.length) return fail(`YouTube shows no video that can play here for “${query}”.`)
    setListed(found)
    return ok(`Here are YouTube results for “${query}”. Tap one, or say “play the first one”.`, { card: card('Video results', found.slice(0, 5).map((v, i) => `${i + 1}. ${v.title}`)) })
  } catch (e) { return fail(e instanceof Error ? e.message : 'The video search failed.') }
}

const category = z.enum(['movie', 'serial', 'other'])
const none = z.object({})
function action<S extends z.ZodType>(name: string, description: string, schema: S, run: (p: z.infer<S>) => Promise<ActionResult>) {
  return defineAction({ name, group: 'application', risk: 'low', description, schema, async run(p) { if (!useApp.getState().settings.streamingEnabled) return fail(OFF); await libraryReady().catch(() => undefined); return run(p) } })
}

async function open(id: string, o: Parameters<typeof player.openVideo>[1] = {}): Promise<ActionResult> {
  const file = await lib.getVideo(id); if (file && !isYouTube(file)) return playFile(file, o)
  quietMusic()
  const r = await player.openVideo(id, o)
  if (!r) return fail('That video is no longer in your library.')
  await go('/streaming')
  const at = r.from ? ` You left off at ${clock(r.from)}.` : ''
  return ok(o?.autoplay ? `Playing “${r.video.title}”.${at}` : `“${r.video.title}” is ready.${at} Press play to continue.`)
}

/** Collection by name, or the only one of a kind. Several matches are asked about, never guessed. */
async function pickCollection(name: string | undefined, type?: VideoCollection['type']): Promise<VideoCollection | string> {
  const all = await lib.listCollections()
  const pool = type ? all.filter((c) => c.type === type) : all
  const hits = name ? lib.findCollections(pool.length ? pool : all, name) : pool
  if (hits.length === 1) return hits[0]
  if (!hits.length) return name ? `I couldn’t find a collection called “${name}”.` : 'You haven’t made a collection like that yet.'
  return `Which one: ${hits.map((c) => c.name).join(', ')}?`
}

async function current(): Promise<Video | undefined> {
  return thisVideo()
}

async function lastWatched(want?: VideoCategory) {
  for (const e of await lib.listHistory()) { const v = await lib.getVideo(e.videoId); if (v && (!want || v.category === want)) return { v, e } }
  return null
}

export const STREAMING_ACTIONS = [
  action('openStreaming', 'Open the Streaming page, optionally on serials, movies, playlists or history.', z.object({ tab: z.enum(['home', 'serials', 'movies', 'playlists', 'history', 'mylist', 'downloads', 'library']).optional() }),
    async (p) => ((await go(`/streaming${p.tab && p.tab !== 'home' ? `?tab=${p.tab}` : ''}`)) ? ok(`Opening ${p.tab && p.tab !== 'home' ? p.tab === 'mylist' ? 'My List' : `your ${p.tab}` : 'Streaming'}.`) : fail('I couldn’t open Streaming.'))),
  action('addYouTubeVideo', 'Save a YouTube video or playlist link to the Streaming library.', z.object({ url: z.string(), category: category.optional() }), async (p) => {
    const r = await lib.addFromUrl(p.url, { category: p.category })
    if (!r.ok) return fail(r.error)
    if (r.kind === 'video') return ok(r.duplicate ? `“${r.video.title}” was already saved.` : `Saved “${r.video.title}”.`)
    return ok(`Imported ${r.added} videos (${r.existing} already saved, ${r.untitled} without a title) into “${r.collection.name}”.`)
  }),
  action('searchStreamingLibrary', 'Find saved videos.', z.object({ query: z.string() }), async (p) => {
    const hits = lib.searchVideos(await lib.listVideos(), p.query)
    return hits.length ? ok(`Found ${hits.length}.`, { card: card('Videos', show(hits)) }) : fail(`No saved video matches “${p.query}”.`)
  }),
  action('playStreamingVideo', 'Play a saved video by name or by its number in the last list.', z.object({ query: z.string().optional(), number: z.number().int().min(1).optional() }), async (p) => {
    if (p.number) {
      const item = listedAt(p.number)
      if (!item) return fail('I don’t have a list with that number. Ask me to show your videos first.')
      return open(typeof item === 'string' ? item : (await lib.saveResult(item, 'other')).id, { autoplay: true })
    }
    const hits = lib.searchVideos(await lib.listVideos(), p.query ?? '')
    if (hits.length === 1) return open(hits[0].id, { autoplay: true })
    if (hits.length) return ok('Which one?', { card: card('Videos', show(hits)) })
    return getSearchKey() ? findVideos(p.query ?? '') : fail(`No saved video matches “${p.query}”.`)
  }),
  action('findStreamingVideos', 'Search YouTube for a movie, serial or video and show the results.', z.object({ query: z.string().min(1), category: category.optional() }), async (p) => {
    const name = p.query.replace(/\s+(movies?|films?|serials?|videos?)$/, '')
    const saved = lib.searchVideos(await lib.listVideos(), name).filter((v) => !p.category || v.category === p.category)
    return saved.length === 1 && saved[0].title.toLowerCase().includes(name) ? open(saved[0].id) : findVideos(p.query)
  }),
  action('pauseStreamingVideo', 'Pause the video.', none, async () => { if (!player.useVideo.getState().video) return fail('No video is open.'); player.pause(); return ok('Video paused.') }),
  action('resumeStreamingVideo', 'Resume the video.', none, async () => {
    const s = player.useVideo.getState()
    if (!s.video || currentPath() !== '/streaming') { const l = await lastWatched(); return l ? open(l.v.id) : fail('You haven’t watched anything yet.') }
    player.play(); return ok(`Resuming “${s.video.title}”.`)
  }),
  action('stopStreamingVideo', 'Close the video.', none, async () => { if (!player.useVideo.getState().video) return fail('No video is open.'); player.stop(); return ok('Video closed.') }),
  action('seekStreamingVideo', 'Jump forward or back in seconds, or to a time.', z.object({ by: z.number().optional(), to: z.number().optional() }), async (p) => {
    const s = player.useVideo.getState(); if (!s.video) return fail('No video is open.')
    player.seek(p.to ?? s.position + (p.by ?? 0)); return ok(`Moved to ${clock(player.useVideo.getState().position)}.`)
  }),
  action('playLastWatchedVideo', 'Open the last watched video where it was left.', z.object({ category: category.optional() }), async (p) => {
    const l = await lastWatched(p.category)
    return l ? open(l.v.id) : fail(p.category ? `There’s no ${p.category} in your watch history.` : 'Your watch history is empty.')
  }),
  action('continueWatching', 'Continue an unfinished video.', z.object({ category: category.optional() }), async (p) => {
    for (const e of lib.unfinished(await lib.listHistory())) { const v = await lib.getVideo(e.videoId); if (v && (!p.category || v.category === p.category)) return open(v.id) }
    return fail(`You have no unfinished ${p.category ?? 'video'}.`)
  }),
  action('getLastWatchedVideo', 'Which video was watched last.', none, async () => { const l = await lastWatched(); return l ? ok(`Last watched: “${l.v.title}”, at ${clock(l.e.positionSec)}.`) : fail('Your watch history is empty.') }),
  action('getCurrentVideo', 'Which video is open now.', none, async () => { const v = player.useVideo.getState().video; return v ? ok(`“${v.title}” is open.`) : fail('No video is open.') }),
  action('getStreamingPlaybackStatus', 'Whether a video is playing and where.', none, async () => { const s = player.useVideo.getState(); return s.video ? ok(`“${s.video.title}” is ${s.status === 'ready' ? 'waiting for play' : s.status} at ${clock(s.position)}${s.duration ? ` of ${clock(s.duration)}` : ''}.`) : ok('No video is open.') }),
  action('getVideoProgress', 'How much of a video has been watched.', z.object({ query: z.string().optional() }), async (p) => {
    const hits = p.query ? lib.searchVideos(await lib.listVideos(), p.query) : []
    if (p.query && hits.length !== 1) return fail(hits.length ? `Which one: ${hits.slice(0, 5).map((v) => v.title).join(', ')}?` : `No saved video matches “${p.query}”.`)
    const v = p.query ? hits[0] : await current(); if (!v) return fail('Your watch history is empty.')
    const e = await lib.getEntry(v.id); const live = player.useVideo.getState()
    if (live.video?.id === v.id && live.duration && live.position) return ok(`You’ve watched ${clock(live.position)} of ${clock(live.duration)} of “${v.title}” (${Math.round((live.position / live.duration) * 100)}%).`)
    const pc = lib.percent(e)
    return ok(!e ? `You haven’t watched “${v.title}” yet.` : pc === 100 ? `You finished “${v.title}”.` : `You’re at ${clock(e.positionSec)} of “${v.title}”${pc === null ? '' : ` (${pc}%)`}.`)
  }),
  action('createVideoCollection', 'Create a video collection.', z.object({ name: z.string().min(1), type: z.enum(['serial', 'movie', 'playlist', 'custom']).default('custom') }), async (p) => { const c = await lib.createCollection(p.name, p.type); return ok(`Created “${c.name}”.`) }),
  action('addVideoToCollection', 'Add the open (or last watched) video to a collection, or file it as a movie or serial.', z.object({ collection: z.string().optional(), type: z.enum(['serial', 'movie']).optional(), collectionId: z.string().optional(), videoId: z.string().optional() }), async (p) => {
    const v = p.videoId ? await lib.getVideo(p.videoId) : await current(); if (!v) return fail('Open a video first, then ask me to add it.')
    if (p.type) await lib.updateVideo(v.id, { category: p.type })
    const ready = p.collection ? lib.defaultName(p.collection) : undefined
    const c = p.collectionId ? (await lib.getCollection(p.collectionId)) ?? 'That playlist no longer exists.' : ready ? await lib.createCollection(ready, 'custom') : await pickCollection(p.collection, p.type)
    if (typeof c === 'string') return p.type && !p.collection ? ok(`Marked “${v.title}” as a ${p.type}. ${c}`) : fail(c)
    return ok((await lib.addToCollection(c.id, v.id)) ? `Added “${v.title}” to “${c.name}”.` : `“${v.title}” is already in “${c.name}”.`)
  }),
  action('removeVideoFromCollection', 'Remove the open video from a collection.', z.object({ collection: z.string().optional(), collectionId: z.string().optional(), videoId: z.string().optional() }), async (p) => {
    const v = p.videoId ? await lib.getVideo(p.videoId) : await current(); const c = p.collectionId ? (await lib.getCollection(p.collectionId)) ?? 'That playlist no longer exists.' : await pickCollection(p.collection); if (!v) return fail('Open a video first.'); if (typeof c === 'string') return fail(c)
    return (await lib.removeFromCollection(c.id, v.id)) ? ok(`Removed “${v.title}” from “${c.name}”.`) : fail(`“${v.title}” isn’t in “${c.name}”.`)
  }),
  action('getVideoCollections', 'List the video collections.', none, async () => { const all = await lib.listCollections(); return all.length ? ok(`You have ${all.length} collection${all.length === 1 ? '' : 's'}.`, { card: card('Collections', all.map((c) => `${c.name} (${c.items.length})`)) }) : ok('You have no video collections yet.') }),
  action('playCollection', 'Play a collection from where it was left.', z.object({ name: z.string().optional(), type: z.enum(['serial', 'movie', 'playlist', 'custom']).optional(), collectionId: z.string().optional() }), async (p) => {
    const c = p.collectionId ? (await lib.getCollection(p.collectionId)) ?? 'That playlist no longer exists.' : await pickCollection(p.name, p.type); if (typeof c === 'string') return fail(c)
    const ids = c.items.map((i) => i.videoId); const id = lib.nextInCollection(c, await lib.listHistory()) ?? ids[0]
    return id ? open(id, { autoplay: true, queue: ids, collectionId: c.id }) : fail(`“${c.name}” is empty.`)
  }),
  action('playNextEpisode', 'Play the next video of the current serial.', none, async () => {
    const s = player.useVideo.getState()
    if (s.video && s.queue.length > 1) { const v = await player.step(1); if (v) { await go('/streaming'); return ok(`Playing “${v.title}”.`) } return fail('That was the last one in this collection.') }
    const c = (await lib.listCollections()).find((x) => x.type === 'serial' && x.lastVideoId)
    if (!c) return fail('Play an episode from a serial first, so I know which one you mean.')
    const ids = c.items.map((i) => i.videoId); const next = ids[ids.indexOf(c.lastVideoId!) + 1]
    return next ? open(next, { autoplay: true, queue: ids, collectionId: c.id }) : fail(`There’s no episode after the last one in “${c.name}”.`)
  }),
  action('getWatchHistory', 'Recently watched videos.', none, async () => {
    const videos: Video[] = []; for (const e of (await lib.listHistory()).slice(0, 8)) { const v = await lib.getVideo(e.videoId); if (v) videos.push(v) }
    return videos.length ? ok('Here’s what you watched recently.', { card: card('Watch history', show(videos)) }) : ok('Your watch history is empty.')
  }),
]
