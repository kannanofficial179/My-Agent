import { beforeEach, describe, expect, it, vi } from 'vitest'
import { closeDb } from '@/db/db'
import type { Playlist } from '@/db/types'
import { useApp } from '@/store/app'
import * as lib from './library'
import { merge3 } from './merge'
import { coverOf, forgetPosterService, refreshArtwork, withArtwork } from './artwork'

// Stand-in answers: article title -> TMDB id (as Wikidata records it) and poster path.
const FILMS: Record<string, string> = { 'Psycho (2020 film)': '1', 'Peranbum Perungobamum': '2', 'Vanakkam Chennai': '3', 'Maan Karate': '4', Poojai: '5', 'Puli (2015 film)': '6', 'Puli (1985 film)': '7' }
let commons: { license: string; nonFree?: string } | null = null
let calls: string[] = []
let down = false
let configured = true
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const claim = (value: string) => [{ mainsnak: { datavalue: { value } } }]

async function net(input: RequestInfo | URL) {
  const u = new URL(String(input), 'http://app'); calls.push(u.hostname)
  if (down) throw new TypeError('offline')
  if (u.hostname === 'www.wikidata.org') return json({ entities: Object.fromEntries(u.searchParams.get('titles')!.split('|').map((title, i) => [`Q${i}`, { sitelinks: { enwiki: { title } }, claims: { ...(FILMS[title] ? { P4947: claim(FILMS[title]) } : {}), ...(commons ? { P3383: claim('Poster.jpg') } : {}) } }])) })
  if (u.hostname === 'commons.wikimedia.org') return json({ query: { pages: [{ imageinfo: [{ thumburl: 'https://upload.wikimedia.org/p.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Poster.jpg', width: 800, extmetadata: { LicenseShortName: { value: commons!.license }, ...(commons!.nonFree ? { NonFree: { value: commons!.nonFree } } : {}) } }] }] } })
  if (u.pathname === '/api/tmdb') {
    const id = u.searchParams.get('id')
    if (u.searchParams.has('query')) return json({ results: [{ id: 80, title: 'Kaththi', original_language: 'ta', release_date: '2014-10-22', poster_path: '/k14.jpg' }, { id: 81, title: 'Kaththi', original_language: 'ta', release_date: '1990-01-01', poster_path: '/k90.jpg' }] })
    return json(id ? { id: Number(id), poster_path: `/p${id}.jpg` } : { configured })
  }
  return json({ query: { pages: [{}] } })
}

const movie = (page: string, extra: Partial<Playlist> = {}): Playlist => ({ id: page, name: `${page} – Original Soundtrack`, kind: 'movie', entity: page.replace(/ \(.*/, ''), wiki: page, auto: true, trackIds: ['b', 'a'], favourite: true, createdAt: 1, updatedAt: 1, art: { url: 'https://i.ytimg.com/vi/x/mqdefault.jpg', source: 'https://youtu.be/x' }, ...extra })
const get = async (id: string) => (await lib.getPlaylist(id))!

beforeEach(async () => {
  vi.restoreAllMocks(); vi.stubGlobal('fetch', vi.fn(net))
  await closeDb(); indexedDB.deleteDatabase('grandmaster-ai'); localStorage.clear(); await useApp.getState().reload()
  await useApp.getState().patchSettings({ agentAutoFetch: true })
  commons = null; calls = []; down = false; configured = true; forgetPosterService()
})

describe('playlist artwork', () => {
  it('never shows a song thumbnail as a cover', () => { expect(coverOf(movie('Poojai'))).toBeUndefined() })

  it('replaces thumbnails on existing playlists with each film’s own poster, changing nothing else', async () => {
    const pages = Object.keys(FILMS)
    for (const page of pages) await lib.putPlaylist(movie(page))
    expect(await refreshArtwork({ delay: 0 })).toBe(pages.length)
    for (const page of pages) {
      const p = await get(page)
      expect(p.art, page).toMatchObject({ provider: 'tmdb', about: page, url: `https://image.tmdb.org/t/p/w500/p${FILMS[page]}.jpg` })
      expect(p).toMatchObject({ trackIds: ['b', 'a'], favourite: true, updatedAt: 1 })
    }
    calls = []; await refreshArtwork({ delay: 0 }); expect(calls).toEqual([])          // remembered, not searched again
  })

  it('shows the titled cover when there is no poster, and looks again once the server has a key', async () => {
    configured = false
    await lib.putPlaylist(movie('Poojai'))
    await refreshArtwork({ delay: 0 })
    expect((await get('Poojai')).art).toBeUndefined()
    calls = []; await refreshArtwork({ delay: 0 }); expect(calls).toEqual([])
    configured = true; forgetPosterService(); await refreshArtwork({ delay: 0 })
    expect(coverOf(await get('Poojai'))?.provider).toBe('tmdb')
  })

  it('takes a Commons poster only when its licence is free', async () => {
    configured = false
    commons = { license: 'Public domain' }
    expect(coverOf(await withArtwork(movie('Poojai')))).toMatchObject({ provider: 'commons', license: 'Public domain' })
    commons = { license: 'Fair use', nonFree: 'true' }
    expect(coverOf(await withArtwork(movie('Maan Karate')))).toBeUndefined()
  })

  it('without a TMDB id, needs the right name, language and year', async () => {
    expect(coverOf(await withArtwork(movie('Kaththi', { description: '2014' })))?.url).toContain('/k14.jpg')
    expect(coverOf(await withArtwork(movie('Kaththi', { id: 'other', description: '2001' })))).toBeUndefined()
  })

  it('leaves things as they are when offline or switched off', async () => {
    down = true
    expect((await withArtwork(movie('Poojai'))).artAt).toBeUndefined()
    down = false; calls = []; await useApp.getState().patchSettings({ agentAutoFetch: false })
    await withArtwork(movie('Poojai')); expect(calls).toEqual([])
  })

  it('never loses a found poster, whoever writes the playlist next', async () => {
    await lib.putPlaylist(movie('Poojai'))
    const stale = await get('Poojai')                                              // read before the poster arrived
    await refreshArtwork({ delay: 0 })
    await lib.putPlaylist({ ...stale, trackIds: ['a'] })
    expect(coverOf(await get('Poojai'))?.provider).toBe('tmdb')
    const poster = (await get('Poojai')).art
    const rec = (art?: object) => ({ id: 'p', updatedAt: 1, ...(art ? { art } : {}) })
    expect(merge3(rec({ url: 'thumb' }), { ...rec(), updatedAt: 9 }, rec(poster)).art).toEqual(poster)
  })

  it('asks Wikidata about many films in one request', async () => {
    for (const page of Object.keys(FILMS)) await lib.putPlaylist(movie(page))
    await refreshArtwork({ delay: 0 })
    expect(calls.filter((h) => h === 'www.wikidata.org')).toHaveLength(1)
  })

  it('does not touch the cover of your own playlists', async () => {
    const mine = movie('x', { kind: undefined })
    expect(await withArtwork(mine)).toBe(mine)
  })
})
