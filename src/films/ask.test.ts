import { describe, expect, it } from 'vitest'
import { filmOf, parseFilm, spell } from './ask'

const film = (t: string, last = false) => { const w = parseFilm(t, last); return w?.kind === 'film' ? w.ask : w }
describe('what a film request says', () => {
  it.each([
    ['Download Aranmanai 2 Tamil movie.', { title: 'Aranmanai 2', language: 'tamil' }],
    ['Bobo, download the movie Sintel in 1080p to my cloud', { title: 'Sintel', quality: 1080, to: 'cloud' }],
    ['please download Night of the Living Dead (1968) movie to this device', { title: 'Night of the Living Dead', year: 1968, to: 'device' }],
    ['download 1917 movie', { title: '1917' }], ['Download English Vinglish Hindi movie', { title: 'English Vinglish', language: 'hindi' }],
    ['Sintel padam download pannu', { title: 'Sintel' }], ['Find the official download option for Sintel', { title: 'Sintel' }],
    ['download Pioneer One season 1 episode 2 series', { title: 'Pioneer One', season: 1, episode: 2 }], ['Find Big Buck Bunny movie and download it in 720p', { title: 'Big Buck Bunny', quality: 720 }], ['download Chandralekha 1948 Tamil movie', { title: 'Chandralekha', year: 1948, language: 'tamil' }],
  ])('%s', (t, want) => { expect(film(t)).toMatchObject(want) })
  it.each(['download this video', 'download it', 'Download this movie', 'download the song Naan Pizhai', 'download my chat', 'download the invoice pdf', 'download https://a.test/x.mp4', 'find my notes', 'download chrome', 'what is Aranmanai 2 movie about?', 'play Sintel movie', 'show my downloaded movies', 'find a movie ticket', 'download my backup', 'save this movie to my cloud', 'find a wallpaper to download'])('leaves alone: %s', (t) => { expect(parseFilm(t, true)).toBeNull() })
  it('lists, progress and follow-ups', () => {
    expect(parseFilm('Search Tamil movies available for offline download.', false)).toEqual({ kind: 'list', language: 'tamil' }); expect(parseFilm('Show the download progress.', false)).toEqual({ kind: 'progress' }); expect(parseFilm('Find another authorized source.', true)).toMatchObject({ kind: 'more', another: true }); expect(parseFilm('Find another authorized source.', false)).toBeNull()
    expect(parseFilm('Find this movie in 1080p.', true)).toEqual({ kind: 'more', change: { quality: 1080 } }); expect(parseFilm('Find the official download option.', true)).toEqual({ kind: 'more', change: { official: true } }); expect(spell({ title: 'Sintel', year: 2010, quality: 1080, to: 'cloud' })).toBe('Find and download Sintel (2010) at 1080p to My Cloud')
  })
  it('takes the film’s name from a long upload title', () => { expect(filmOf('Bachelor | Full Movie | G. V. Prakash Kumar | Sathish')).toBe('Bachelor'); expect(filmOf('Aranmanai 2 Full Movie HD')).toBe('Aranmanai 2') })
})
