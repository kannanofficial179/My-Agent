import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb } from '@/db/db'
import { breakdown, bytes, sizeOf, storageUsage } from './storageUsage'

beforeEach(async () => { await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); localStorage.clear() })

describe('storage measurements', () => {
  it('counts text as its real bytes and files at their full size', () => {
    expect(sizeOf({ a: 'x' })).toBe(9)
    expect(sizeOf({ name: 'அ' })).toBe(14)
    expect(sizeOf({ f: new Blob([new Uint8Array(5000)]) })).toBeGreaterThan(5000)
  })
  it('groups what is really stored, and shows nothing for what isn’t there', async () => {
    await (await getDb()).put('playlists', { id: 'p', name: 'Mine', trackIds: [], favourite: false, createdAt: 1, updatedAt: 1 })
    const u = await storageUsage()
    expect(u.parts.find((p) => p.name === 'Music library & playlists')).toMatchObject({ items: 1 })
    expect(u.parts.find((p) => p.name === 'Movie posters')).toBeUndefined()
  })
  it('adds up to the browser’s own total, and never invents free space', () => {
    const b = breakdown({ used: 1000, allowed: 5000, parts: [{ name: 'Movie posters', bytes: 750, items: 3 }] })
    expect(b.free).toBe(4000)
    expect(b.rows.map((r) => [r.name, r.share])).toEqual([['Movie posters', 0.75], ['Not itemised (browser overhead)', 0.25]])
    expect(breakdown({ parts: [] })).toMatchObject({ total: 0, free: undefined, rows: [] })
    expect(bytes(1536)).toBe('1.5 KB')
  })
})
