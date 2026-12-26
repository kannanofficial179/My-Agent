import { describe, expect, it } from 'vitest'
import { parseCloud } from '@/agent/cloudFlow'
import { tell } from '@/agent/narrator'
import { ALLOWANCE, bytes, clock, inspect, LIMIT, Meter, percent, pick, renamed, safeName, saveAs, trail, uniqueName, usageOf } from './logic'
import type { CloudFile, CloudFolder } from './types'

const f = (id: string, o: Partial<CloudFile> = {}): CloudFile => ({ id, ownerUid: 'u', name: `${id}.jpg`, path: '', thumbPath: null, kind: 'photo', mime: 'image/jpeg', size: 10, uploadedAt: 1, updatedAt: 1, modifiedAt: 1, width: null, height: null, duration: null, favourite: false, folderId: null, albumIds: [], trashedAt: null, viewedAt: null, position: 0, ...o })

describe('what may be stored', () => {
  it('sorts files by their type, or their ending when the browser gives none', () => {
    expect(inspect({ name: 'a.jpg', type: 'image/jpeg', size: 5 })).toEqual({ kind: 'photo', mime: 'image/jpeg' })
    expect(inspect({ name: 'a.MKV', type: '', size: 5 })).toEqual({ kind: 'video', mime: 'video/x-matroska' })
    expect(inspect({ name: 'a.mov', type: 'video/quicktime', size: 5 })).toMatchObject({ kind: 'video' })
    expect(inspect({ name: 'a.zip', type: 'application/x-zip-compressed', size: 5 })).toEqual({ kind: 'file', mime: 'application/zip' })
    expect(inspect({ name: 'a.mp4', type: 'video/mp4;codecs=avc1', size: 5 })).toEqual({ kind: 'video', mime: 'video/mp4' })
  })
  it('refuses programs, web pages, empty and too large files', () => {
    for (const [name, type] of [['a.exe', 'application/x-msdownload'], ['a.html', 'text/html'], ['a.svg', 'image/svg+xml'], ['a.js', 'text/javascript'], ['a', ''], ['a.exe', '']]) expect(inspect({ name, type, size: 5 })).toHaveProperty('error')
    expect(inspect({ name: 'a.jpg', type: 'image/jpeg', size: 0 })).toHaveProperty('error'); expect(inspect({ name: 'a.jpg', type: 'image/jpeg', size: LIMIT.photo + 1 })).toHaveProperty('error')
  })
})
describe('names', () => {
  it('are made safe', () => { expect(safeName('../../etc/passwd')).toBe('-..-etc-passwd'); expect(safeName('a\u202egpj.exe')).toBe('agpj.exe'); expect(safeName(' .. ')).toBe('Untitled'); expect(safeName('கோவில்.jpg')).toBe('கோவில்.jpg'); const l = safeName(`${'x'.repeat(400)}.jpeg`); expect(l).toHaveLength(180); expect(l.endsWith('.jpeg')).toBe(true) })
  it('never clash', () => { expect(uniqueName('trip.jpg', ['TRIP.jpg', 'trip (2).jpg'])).toBe('trip (3).jpg'); expect(uniqueName('notes', ['notes'])).toBe('notes (2)'); expect(uniqueName('b.jpg', ['a.jpg'])).toBe('b.jpg') })
  it('keep their ending', () => { expect(renamed('a.jpg', 'beach')).toBe('beach.jpg'); expect(renamed('a.jpg', 'beach.JPG')).toBe('beach.JPG'); expect(renamed('a.jpg', 'v1.2')).toBe('v1.2.jpg') })
  it('cannot break out of the download header', () => { const h = saveAs('a"; x\r\n"é.jpg'); expect(h).not.toMatch(/[\r\n]/); expect(h.match(/"/g)).toHaveLength(2); expect(h).toContain("filename*=UTF-8''") })
})
describe('numbers', () => {
  it('reads sizes and times', () => { expect(bytes(130023424)).toBe('124 MB'); expect(bytes(1536)).toBe('1.5 KB'); expect(bytes(0)).toBe('0 B'); expect(clock(3725)).toBe('1:02:05'); expect(clock(NaN)).toBe('0:00'); expect(`${bytes(ALLOWANCE / 2)} / ${bytes(ALLOWANCE)} ${percent(ALLOWANCE / 2)}`).toBe('2.5 GB / 5 GB 50%'); expect(percent(0)).toBe('0%'); expect(percent(1000)).toBe('<0.1%'); expect(percent(ALLOWANCE * 0.999)).toBe('99%') })
  it('gives no speed until it has been measured, and forgets a stalled past', () => {
    const m = new Meter(); m.add(0, 0); expect(m.read(100)).toEqual({ speed: null, eta: null }); m.add(500, 500); expect(m.read(9000).speed).toBeNull(); m.add(3000, 3000); expect(m.read(9000)).toEqual({ speed: 1000, eta: 6 })
    m.add(3000, 12000); m.add(3000, 13000); expect(m.read(9000).speed).toBeNull()
  })
  it('adds up the library by kind, with Trash apart', () => { const u = usageOf([f('a', { size: 5 }), f('b', { size: 7, kind: 'video' }), f('c', { size: 9, trashedAt: 1 })]); expect(u).toMatchObject({ total: 21, count: 2, by: { photo: { size: 5, count: 1 }, video: { size: 7, count: 1 } }, trash: { size: 9, count: 1 } }); expect(u.largest.map((x) => x.id)).toEqual(['b', 'a']) })
})
describe('lists', () => {
  const all = [f('a', { uploadedAt: 3, size: 1, name: 'Vacation 10.jpg' }), f('b', { uploadedAt: 1, size: 9, name: 'vacation 2.jpg', folderId: 'x', albumIds: ['al'] }), f('v', { uploadedAt: 2, kind: 'video', name: 'clip.mp4', viewedAt: 5, favourite: true }), f('t', { trashedAt: 4 })]
  const ids = (a: Parameters<typeof pick>[1]) => pick(all, a).map((x) => x.id).join('')
  it('filters and sorts', () => {
    expect(ids({ view: 'all' })).toBe('avb'); expect(ids({ view: 'all', sort: 'oldest' })).toBe('bva'); expect(ids({ view: 'all', sort: 'name' })).toBe('vba'); expect(ids({ view: 'all', sort: 'size' })[0]).toBe('v'); expect(ids({ view: 'photos' })).toBe('ab'); expect(ids({ view: 'videos' })).toBe('v')
    expect(ids({ view: 'trash' })).toBe('t'); expect(ids({ view: 'viewed' })).toBe('v'); expect(ids({ view: 'favourites' })).toBe('v'); expect(ids({ view: 'folders' })).toBe('av'); expect(ids({ view: 'folders', folder: 'x' })).toBe('b'); expect(ids({ view: 'albums', album: 'al' })).toBe('b'); expect(ids({ view: 'all', q: 'VACATION 10' })).toBe('a'); expect(ids({ view: 'albums', album: 'al', q: 'nope' })).toBe('')
  })
  it('follows folders up, and stops at a loop', () => { const d = (id: string, parentId: string | null) => ({ id, parentId, kind: 'folder', name: id }) as CloudFolder; expect(trail([d('a', null), d('b', 'a')], 'b').map((x) => x.id)).toEqual(['a', 'b']); expect(trail([d('a', 'b'), d('b', 'a')], 'b')).toHaveLength(2) })
})
describe('Bobo', () => {
  const go = (t: string, files?: string[]) => { const r = parseCloud(t, files); return r && [r.action, r.params] }
  it('understands every command in the plan', () => {
    expect(go('Open my cloud storage.')).toEqual(['openCloud', {}]); expect(go('Show my photos.')).toEqual(['openCloud', { view: 'photos' }]); expect(go('Show my videos.')).toEqual(['openCloud', { view: 'videos' }]); expect(go('Open my recent photos.')).toEqual(['openCloud', { view: 'photos' }])
    expect(go('Play my latest uploaded video.')).toEqual(['openCloudFile', { pick: 'latest', kind: 'video' }]); expect(go('Find my largest video.')).toEqual(['openCloudFile', { pick: 'largest', kind: 'video' }]); expect(go('Show videos uploaded this month.')).toEqual(['findCloudFiles', { kind: 'video', since: 'month' }])
    expect(go('Find a photo named vacation.')).toEqual(['findCloudFiles', { kind: 'photo', query: 'vacation' }]); expect(go('Upload this selected file to Cloud.', ['x'])).toEqual(['uploadToCloud', { fileIds: ['x'] }]); expect(go('Show my cloud storage usage.')).toEqual(['getCloudUsage', {}])
  })
  it('also understands', () => { expect(go('how much cloud storage am i using')).toEqual(['getCloudUsage', {}]); expect(go('delete beach.jpg from my cloud')).toEqual(['trashCloudFile', { query: 'beach.jpg', kind: undefined }]); expect(go('open my cloud')).toEqual(['openCloud', {}]); expect(go('open my local media')).toEqual(['openCloud', { view: 'local' }]) })
  it('leaves everything else alone', () => { for (const t of ['show me videos of cats', 'play a video', 'what is cloud computing', 'how does cloud storage work', 'show my tasks', 'find a song called clouds', 'play my music', 'delete my latest note', 'delete the latest file', 'upload my resume', 'open streaming', 'show my playlists', 'what is a cloud', 'latest news', 'compare google cloud and aws', 'open my notes']) expect(go(t), t).toBeNull() })
  it('says what it is doing in plain words', () => { expect(tell('uploadToCloud')?.now).toBe('Uploading your files to the cloud…'); expect(tell('getCloudUsage')?.now).toBe('Checking your cloud storage…') })
})
