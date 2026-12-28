import { describe, expect, it } from 'vitest'
import { deeper, filesOn, heightIn, isAbout, ranked } from './files'
import { single, type Film } from './identify'
import { isPirate, licenceOn, mayKeep, serviceOf, type Seen } from './rights'

const film = (p: Partial<Film> = {}): Film => ({ title: 'Kite Days', year: 2012, languages: ['English'], cast: [], names: ['Kite Days'], rights: { kind: 'unknown' }, official: ['https://kitedays.example/'], pages: [], ...p })
const page = (url: string, text: string[] = [], links: { text: string; url: string }[] = []): Seen => ({ url, title: 'Kite Days (2012)', blocks: text.map((x) => ({ text: x })), links })
const CC = { text: 'CC BY', url: 'https://creativecommons.org/licenses/by/3.0/' }, free = film({ rights: { kind: 'free', label: 'public domain', where: 'United States' }, pages: ['https://archive.org/details/kite_days'] })
describe('may it be kept', () => {
  it('says no to an uploader’s own word, for a protected and for an unknown film', () => {
    const p = page('https://archive.org/details/upload', ['Kite Days is licensed under Creative Commons Attribution.'], [CC]); expect(mayKeep(film({ rights: { kind: 'protected' } }), p)).toMatchObject({ ok: false, why: expect.stringContaining('only the uploader’s word') }); expect(mayKeep(film(), p).ok).toBe(false); expect(mayKeep(film(), page('https://a.example/x', ['Free download, click here'])).ok).toBe(false)
  })
  it('says yes to a recorded free film on a page its record names or that says so, and names the country', () => {
    expect(mayKeep(free, page('https://archive.org/details/kite_days'))).toMatchObject({ ok: true, licence: 'public domain in United States' }); expect(mayKeep(free, page('https://other.example/k', ['The film is in the public domain.'])).ok).toBe(true); expect(mayKeep(free, page('https://other.example/k', ['Download now'])).ok).toBe(false)
  })
  it('takes the official site’s licence, not the mere fact that it is official', () => {
    expect(mayKeep(film(), page('https://www.kitedays.example/download', ['Kite Days is licensed under the Creative Commons Attribution 3.0 licence.'], [CC]))).toMatchObject({ ok: true, licence: 'Creative Commons Attribution 3.0' }); expect(mayKeep(film(), page('https://kitedays.example/', ['Buy tickets'])).ok).toBe(false)
    expect(mayKeep(film({ official: ['https://www.youtube.com/@kite'] }), page('https://www.youtube.com/watch?v=1', ['The film is licensed under Creative Commons Attribution.'])).ok).toBe(false)
  })
  it('does not believe “public domain” about a film recorded as copyrighted, not even on its own site', () => { const own = film({ rights: { kind: 'protected' } }); expect(mayKeep(own, page('https://kitedays.example/', ['This film is in the public domain.']))).toMatchObject({ ok: false, why: expect.stringContaining('recorded as copyrighted') }); expect(mayKeep(own, page('https://kitedays.example/', ['Kite Days is licensed under the Creative Commons Attribution 3.0 licence.'])).ok).toBe(true) })
  it('is not fooled by a website’s footer or a denial', () => {
    expect(licenceOn(page('https://w.example', ['Text is available under the Creative Commons Attribution-ShareAlike License']))).toBeNull(); expect(licenceOn(page('https://w.example', ['This film is not in the public domain.']))).toBeNull(); expect(licenceOn(page('https://w.example', ['© 2016. All rights reserved.']))).toBeNull()
  })
  it('knows pirate sites and licensed services', () => { expect(isPirate('https://www.tamilrockers.ws/x')).toBe(true); expect(isPirate('https://x.example/a', 'Kite Days 2012 HDRip x264')).toBe(true); expect(isPirate('https://archive.org/details/kite_days', 'Kite Days')).toBe(false); expect(serviceOf('https://www.hotstar.com/in/movies/x')).toBe('JioHotstar'); expect(serviceOf('https://hotstar.com.evil.example/')).toBeUndefined() })
})
describe('which film', () => { it('a re-edited version is not a second film, another year or director is', () => { const a = film({ id: 'a', director: 'Asha Raman', minutes: 90 }), b = film({ id: 'b', director: 'Asha Raman and Ben Roy' }), c = film({ id: 'c', director: 'Asha Raman', year: 1990 }), d = film({ id: 'd', director: 'Someone Else' }); expect(single([b, a, c, d]).map((f) => f.id)).toEqual(['a', 'c', 'd']) }) })
describe('which file', () => {
  const L = (...u: string[]) => u.map((x) => ({ text: '', url: `https://s.example/d/${x}` }))
  it('takes videos, not trailers, pages, programs or archives', () => { expect(filesOn(L('kite_1080p.mp4', 'kite_trailer.mp4', 'kite.exe', 'kite.zip', 'poster.jpg', 'kite_720p.webm?utm_source=x', 'kite.mp4.exe'), film(), { title: 'Kite Days' }).map((f) => [f.name, f.height, f.url])).toEqual([['kite_1080p.mp4', 1080, 'https://s.example/d/kite_1080p.mp4'], ['kite_720p.webm', 720, 'https://s.example/d/kite_720p.webm']]) })
  it('prefers what was asked, else a good picture this browser plays', () => {
    const f = filesOn(L('k_2160p.mp4', 'k_1080p.mkv', 'k_1080p.mp4', 'k_480p.mp4', 'k.avi'), film(), { title: 'x' }); expect(ranked(f)[0].name).toBe('k_1080p.mp4'); expect(ranked(f, 480)[0].name).toBe('k_480p.mp4'); expect(ranked(f, 720)[0].height).toBe(1080); expect(heightIn('1,920 × 1,080, 14 min')).toBe(1080)
  })
  it('one episode, when one was asked for', () => { expect(filesOn(L('kite_s01e01.mp4', 'kite_s01e02.mp4'), film(), { title: 'x', episode: 2 }).map((f) => f.name)).toEqual(['kite_s01e02.mp4']) })
  it('knows a page about another film or another year', () => { const a = (title: string) => isAbout({ title, url: 'https://x', blocks: [] }, film()); expect(a('Kite Days (2012) – Archive')).toBe(true); expect(a('Kite Days 1980')).toBe(false); expect(a('Sky Days')).toBe(false) })
  it('follows the page’s own downloads link, on the same site only', () => { expect(deeper({ url: 'https://a.example/f', links: [{ text: 'Show All', url: 'https://a.example/files#x' }, { text: 'Download', url: 'https://ads.example/' }, { text: 'About', url: 'https://a.example/about' }] })).toEqual(['https://a.example/files']) })
})
