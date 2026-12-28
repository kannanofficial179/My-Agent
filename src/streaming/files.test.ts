import { Blob as RealBlob } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDb } from '@/db/db'
import type { OfflineVideo, Video, VideoCollection, WatchEntry } from '@/db/types'
import { useAuth } from '@/lib/auth'
import { useCloud } from '@/cloud/store'
import type { CloudFile } from '@/cloud/types'
import { fromVideos } from '@/share/serialize'
import { parseStreaming, parseVideoToCloud } from './commands'
import * as lib from './library'
import { addPart, blobOf, dropCopy, intact, putRecord, record } from './offline'
import { openSheet, leaveSheets } from './sheets'
import { filtered, shelves, similar } from './shelves'
import { canDownload, canUpload, cannotPlay, keepFile, NOT_SUPPORTED, placeOf } from './source'

const v = (id: string, p: Partial<Video> = {}): Video => ({ id, youtubeVideoId: '', source: 'file', title: id, sourceUrl: '', category: 'other', createdAt: 1, updatedAt: 1, ...p })
const copy = (id: string, p: Partial<OfflineVideo> = {}): OfflineVideo => ({ id, owner: '', title: id, name: `${id}.webm`, mime: 'video/webm', size: 6, got: 0, parts: 0, status: 'downloading', from: 'file', modifiedAt: 1, at: 1, category: 'other', ...p })
const seen = (videoId: string, p: Partial<WatchEntry> = {}): WatchEntry => ({ videoId, positionSec: 30, durationSec: 100, lastWatchedAt: 5, completed: false, ...p })
const file = (id: string, p: Partial<CloudFile> = {}): CloudFile => ({ id, ownerUid: 'u1', name: `${id}.mp4`, path: `users/u1/cloud/videos/${id}`, thumbPath: null, kind: 'video', mime: 'video/mp4', size: 10, uploadedAt: 1, updatedAt: 1, modifiedAt: 1, width: null, height: null, duration: 100, favourite: false, folderId: null, albumIds: [], trashedAt: null, viewedAt: null, position: 0, ...p })
const as = (uid: string | null) => useAuth.setState({ user: uid ? ({ uid } as never) : null })

beforeEach(async () => { as(null); useCloud.setState({ files: [], status: 'off' }); leaveSheets(); await lib.clearStreamingData() })

describe('what may be saved', () => {
  it('never offers a YouTube video, and says why', () => { const y = v('y', { youtubeVideoId: 'dQw4w9WgXcQ', source: undefined }); expect(canDownload(y)).toEqual({ ok: false, why: NOT_SUPPORTED }); expect(canUpload(y).ok).toBe(false); expect(placeOf(y, copy('y', { status: 'completed' }))).toBeNull() })
  it('needs the file itself, and an account for the cloud', () => { const a = v('a', { file: { name: 'a.mp4', mime: 'video/mp4', size: 3 } }); expect(canDownload(a).why).toMatch(/Choose the file again/); keepFile('a', new File(['abc'], 'a.mp4', { type: 'video/mp4' })); expect(canDownload(a).ok).toBe(true); expect(canUpload(a).ok).toBe(false) })
  it('plays the stored copy first, and never another account’s', () => { const c = v('cloud:x', { source: 'cloud', cloudId: 'x', owner: 'u1' }), r = copy('cloud:x', { status: 'completed', owner: 'u1' }); as('u1'); expect(placeOf(c, r)).toBe('offline'); expect(cannotPlay(c, r)).toBeNull(); as('u2'); expect(placeOf(c, r)).toBeNull(); expect(cannotPlay(c, r)).toBeTruthy() })
  it('says a cloud video needs the internet', () => { as('u1'); useCloud.setState({ files: [file('x')], status: 'ready' }); const off = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); expect(cannotPlay(v('cloud:x', { source: 'cloud', cloudId: 'x' }))).toMatch(/needs the internet/); off.mockRestore() })
  it('sharing leaves a person’s own files out', () => { expect(JSON.stringify(fromVideos([v('mine'), v('y', { youtubeVideoId: 'dQw4w9WgXcQ', title: 'Clip' })]))).not.toContain('mine') })
})

describe('the stored copy', () => {
  // the pretend browser's own Blob is lost when it is stored; Node's survives, as in a real browser
  beforeEach(() => { vi.stubGlobal('Blob', RealBlob) }); afterEach(() => { vi.unstubAllGlobals() })
  it('counts exactly what is stored, puts it back together and notices damage', async () => {
    let r = copy('p'); await putRecord(r); r = await addPart(r, new Uint8Array([1, 2, 3, 4])); expect((await record('p'))?.got).toBe(4); await expect(blobOf(r)).rejects.toThrow(/missing/)
    r = await addPart(r, new Uint8Array([5, 6])); expect((await blobOf(r)).size).toBe(6)
    const db = await getDb(); await db.delete('offlineParts', ['p', 0]); expect(await intact(r)).toBe(false); await expect(blobOf(r)).rejects.toThrow(/missing/)
    await dropCopy('p'); expect(await record('p')).toBeUndefined(); expect(await db.count('offlineParts')).toBe(0)
  })
})

describe('the library', () => {
  it('shows the account’s cloud videos without copying them, and keeps a new name', async () => {
    as('u1'); useCloud.setState({ files: [file('x', { name: 'summer_trip.mp4' })], status: 'ready' }); expect((await lib.listVideos()).map((x) => x.title)).toEqual(['summer trip']); expect(await (await getDb()).count('videos')).toBe(0)
    await lib.updateVideo('cloud:x', { title: 'Summer' }); expect((await lib.listVideos()).map((x) => x.title)).toEqual(['Summer']); as('u2'); useCloud.setState({ files: [], status: 'ready' }); expect(await lib.listVideos()).toEqual([])
  })
  it('takes the newer place, whichever device it came from', async () => {
    as('u1'); useCloud.setState({ files: [file('x', { position: 40, viewedAt: 50 })], status: 'ready' }); expect(await lib.getEntry('cloud:x')).toMatchObject({ positionSec: 40, completed: false })
    await lib.saveProgress('cloud:x', 70, 100); expect(await lib.getEntry('cloud:x')).toMatchObject({ positionSec: 70 }); useCloud.setState({ files: [file('x', { position: 80, viewedAt: Date.now() + 1000 })] }); expect(await lib.getEntry('cloud:x')).toMatchObject({ positionSec: 80 })
  })
  it('My List is a collection like any other, made once', async () => { await (await getDb()).put('videos', v('a')); await lib.setMyList('a', true); await lib.setMyList('a', true); const c = await lib.listCollections(); expect(c).toHaveLength(1); expect(lib.inMyList(c, 'a')).toBe(true); await lib.setMyList('a', false); expect(lib.inMyList(await lib.listCollections(), 'a')).toBe(false); expect(lib.defaultName('list')).toBe('My List') })
})

describe('shelves', () => {
  const show: VideoCollection = { id: 's', name: 'Night Train', type: 'serial', items: [{ videoId: 'e1', season: 1, episode: 1 }, { videoId: 'e2', season: 1, episode: 2 }], createdAt: 1, updatedAt: 1 }
  const l = { videos: [v('e1'), v('e2'), v('film', { category: 'movie', genre: 'Comedy' }), v('lone', { genre: 'comedy' })], collections: [show], history: [seen('film'), seen('e1', { completed: true, positionSec: 100 })], copies: [copy('film', { status: 'completed' }), copy('lone')] }
  it('has only what is really there', () => { const s = shelves(l); expect(s.continuing.map((x) => x.id)).toEqual(['film']); expect(s.offline.map((x) => x.id)).toEqual(['film']); expect(s.myList).toEqual([]); expect(s.movies.map((x) => x.id)).toEqual(['film']); expect(shelves(l, true).continuing).toHaveLength(2) })
  it('recommends for a reason or not at all', () => { expect(similar(l.videos[2], l).map((x) => x.id)).toEqual(['lone']); expect(shelves({ ...l, history: [seen('e1')] }).like?.videos.map((x) => x.id)).toEqual(['e2']); expect(shelves({ ...l, videos: [v('one'), v('two')], collections: [], history: [seen('one')] }).like).toBeNull() })
  it('filters', () => { const ids = (f: Parameters<typeof filtered>[0]) => filtered(f, l, (x) => x.id === 'e2').map((x) => x.id); expect(ids('serials')).toEqual(['e1', 'e2']); expect(ids('cloud')).toEqual(['e2']); expect(ids('done')).toEqual(['e1']); expect(ids('offline')).toEqual(['film']) })
  it('finds an episode by its number', () => { const f = (q: string) => lib.searchLibrary(l.videos, l.collections, q).map((x) => x.id); expect(f('night train season 1 episode 2')).toEqual(['e2']); expect(f('night train')).toEqual(['e1', 'e2']); expect(f('comedy')).toEqual(['film', 'lone']) })
})

it.each([
  ['Download this movie.', 'downloadStreamingVideo'], ['Show my downloaded movies.', 'showDownloadedVideos'], ['Play my downloaded videos.', 'playDownloadedVideos'], ['Continue watching my last movie.', 'continueWatching'],
  ['How much storage is remaining?', 'getStreamingStorage'], ['Delete this downloaded copy.', 'deleteDownloadedCopy'], ['open my list', 'openStreaming'], ['save this video offline', 'downloadStreamingVideo'],
])('understands “%s”', (t, action) => expect(parseStreaming(t)?.action).toBe(action))
it('“this video to my cloud” means Streaming only while one is meant there', () => { expect(parseVideoToCloud('Save this video to my cloud.')).toBeNull(); openSheet('details', 'a'); expect(parseVideoToCloud('Save this video to my cloud.')?.action).toBe('saveStreamingVideoToCloud'); expect(parseVideoToCloud('save my photos to my cloud')).toBeNull() })
