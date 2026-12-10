import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb } from '@/db/db'
import type { Playlist } from '@/db/types'
import { useApp } from '@/store/app'
import * as lib from './library'
import { mergeDuplicates } from './dedupe'

const list = (id: string, extra: Partial<Playlist> = {}): Playlist => ({ id, name: 'Poojai – Original Soundtrack', kind: 'movie', entity: 'Poojai', wiki: 'Poojai', auto: true, trackIds: [], favourite: false, createdAt: 5, updatedAt: 5, expected: [{ title: 'One' }, { title: 'Two' }], ...extra })
const ids = async () => (await lib.listPlaylists()).map((p) => p.id).sort()

beforeEach(async () => { await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); localStorage.clear(); await useApp.getState().reload() })

describe('duplicate collections', () => {
  it('folds copies of one film into one, keeping songs, favourite and removals', async () => {
    await lib.putPlaylist(list('random-1', { createdAt: 1, favourite: true, trackIds: ['b'], expected: [{ title: 'One' }, { title: 'Two', trackId: 'b' }] }))
    await lib.putPlaylist(list('movie-pojai', { trackIds: ['a'], removed: ['x'], expected: [{ title: 'One', trackId: 'a' }, { title: 'Two' }] }))
    expect(await mergeDuplicates()).toBe(1)
    const [p] = await lib.listPlaylists()
    expect(p).toMatchObject({ id: 'movie-pojai', favourite: true, trackIds: ['a', 'b'], removed: ['x'] })
    expect(p.expected!.map((e) => e.trackId)).toEqual(['a', 'b'])
    expect(await lib.dismissedLists()).toEqual([])
    expect(await mergeDuplicates()).toBe(0)
  })
  it('merges the same songs under another article name, and repeated artist collections', async () => {
    await lib.putPlaylist(list('movie-pojai')); await lib.putPlaylist(list('other', { wiki: 'Poojai (film)' }))
    await lib.putPlaylist(list('composer-yuvan', { kind: 'composer', entity: 'Yuvan', wiki: undefined })); await lib.putPlaylist(list('zzz', { kind: 'composer', entity: 'Yuvan', wiki: undefined }))
    expect(await mergeDuplicates()).toBe(2)
    expect(await ids()).toEqual(['composer-yuvan', 'movie-pojai'])
  })
  it('leaves different films of one name, and your own playlists, alone', async () => {
    await lib.putPlaylist(list('movie-puli', { entity: 'Puli', wiki: 'Puli (2015 film)' }))
    await lib.putPlaylist(list('movie-puli1985', { entity: 'Puli', wiki: 'Puli (1985 film)', expected: [{ title: 'Other' }] }))
    for (const id of ['mine-1', 'mine-2']) await lib.putPlaylist(list(id, { kind: undefined, name: 'Drive', auto: undefined }))
    expect(await mergeDuplicates()).toBe(0)
    expect(await ids()).toHaveLength(4)
  })
})
