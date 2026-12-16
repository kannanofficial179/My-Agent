import { describe, expect, it } from 'vitest'
import type { Track } from '@/db/types'
import { searchLibrary } from './universalSearch'

let n = 0
const t = (title: string, artist: string, language: string, tag: string, o: Partial<Track> = {}): Track => ({ id: `t${++n}`, kind: 'youtube', title, artist, language, tags: [tag], addedAt: n, favourite: false, playCount: 0, ...o } as Track)
const lib: Track[] = [
  t('Po Nee Po', 'Mohit Chauhan', 'tamil', 'sad', { composer: 'Anirudh Ravichander' }),
  t('Kanave Kanave', 'Anirudh Ravichander', 'tamil', 'sad'),
  t('Vaathi Coming', 'Anirudh Ravichander', 'tamil', 'mass'),
  t('Aaluma Doluma', 'Anirudh Ravichander', 'tamil', 'kuthu'),
  t('New York Nagaram', 'A. R. Rahman', 'tamil', 'melody'),
  t('Ilaya Nila', 'S. P. Balasubrahmanyam', 'tamil', 'classic'),
  t('Channa Mereya', 'Arijit Singh', 'hindi', 'sad'),
  t('Tum Hi Ho', 'Arijit Singh', 'hindi', 'romantic'),
  t('Shape of You', 'Ed Sheeran', 'english', 'party'),
  t('Someone Like You', 'Adele', 'english', 'sad'),
  t('Eye of the Tiger', 'Survivor', 'english', 'workout'),
]
const find = (q: string) => searchLibrary(q, lib, []).songs.map((s) => s.title).sort()
const allSad = ['Channa Mereya', 'Kanave Kanave', 'Po Nee Po', 'Someone Like You']
const allTamil = lib.filter((x) => x.language === 'tamil').map((x) => x.title).sort()

describe('searches typed the way people type them', () => {
  it.each(['kadhal tholvi songs', 'feeling sad', 'i am sad play something', 'songs for crying'])('%s finds the sad songs', (q) => expect(find(q)).toEqual(allSad))
  it.each([
    ['anirudh sad songs', ['Kanave Kanave', 'Po Nee Po']],
    ['anirudh kuthu', ['Aaluma Doluma']],
    ['arijit sad songs', ['Channa Mereya']],
    ['rahman melody', ['New York Nagaram']],
  ])('%s keeps to that artist and that mood', (q, want) => expect(find(q)).toEqual(want))
  it.each([
    ['anirudh hits', ['Aaluma Doluma', 'Kanave Kanave', 'Po Nee Po', 'Vaathi Coming']],
    ['gym songs', ['Eye of the Tiger']],
    ['old tamil songs', ['Ilaya Nila']],
    ['shape of u', ['Shape of You']],
  ])('%s', (q, want) => expect(find(q)).toEqual(want))
  it.each(['top tamil songs', 'new tamil songs', 'best tamil songs'])('%s means Tamil songs', (q) => expect(find(q)).toEqual(allTamil))
  it('"new" is still part of a song name when nothing else is asked for', () => expect(find('new york')).toEqual(['New York Nagaram']))
})
