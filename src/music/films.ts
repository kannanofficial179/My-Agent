/**
 * Films to open as playlists: a few well-loved soundtracks for the home page, and the film a search is asking for.
 * Every film listed here has a Wikipedia article with a real track list. A film becomes a playlist only when it is opened.
 */
import type { Playlist } from '@/db/types'
import { nameKey } from './catalogue'
import { soundtrackPlaylist, webFetch } from './collections'
import { canDiscover } from './discover'
import { fetchMissing } from './missing'
import type { Lang } from './mood'
import { findFilms, type Film } from './soundtrack'
import { normalizeQuery, parseIntent } from './universalSearch'

const FILMS: Record<Lang, [page: string, year: number][]> = {
  tamil: [['Leo (2023 Indian film)', 2023], ['Vaaranam Aayiram', 2008], ['Vikram (2022 film)', 2022], ['Vinnaithaandi Varuvaayaa', 2010], ['Jailer (2023 Tamil film)', 2023], ["'96 (film)", 2018], ['Master (2021 film)', 2021], ['Alaipayuthey', 2000], ['Minnale', 2001], ['Ponniyin Selvan: I', 2022], ['Petta (film)', 2019], ['Enthiran', 2010], ['Ghilli', 2004], ['Raja Rani (2013 film)', 2013], ['Kaakha Kaakha', 2003], ['Roja (film)', 1992], ['Mersal (film)', 2017], ['Amaran (2024 film)', 2024]],
  hindi: [['Rockstar (2011 film)', 2011], ['Yeh Jawaani Hai Deewani', 2013], ['Kal Ho Naa Ho', 2003], ['Ae Dil Hai Mushkil', 2016], ['Dilwale Dulhania Le Jayenge', 1995], ['Lagaan', 2001], ['Jab We Met', 2007], ['Aashiqui 2', 2013], ['Kabir Singh', 2019]],
  telugu: [['Ala Vaikunthapurramuloo', 2020], ['Pushpa: The Rise', 2021], ['RRR', 2022], ['Geetha Govindam', 2018], ['Sita Ramam', 2022], ['Magadheera', 2009], ['Rangasthalam', 2018], ['Hi Nanna', 2023], ['Arya 2', 2009], ['Baahubali: The Beginning', 2015]],
  malayalam: [['Premam', 2015], ['Hridayam', 2022], ['Aavesham (2024 film)', 2024], ['Manjummel Boys', 2024], ['Kumbalangi Nights', 2019], ['Thattathin Marayathu', 2012], ['Ustad Hotel', 2012], ['Charlie (2015 Malayalam film)', 2015]],
  english: [['La La Land', 2016], ['The Greatest Showman', 2017], ['The Lion King', 1994], ['Moana (2016 film)', 2016], ['Frozen (2013 film)', 2013], ['Coco (2017 film)', 2017], ['Aladdin (2019 film)', 2019], ['A Star Is Born (2018 film)', 2018]],
}

export const isSaved = (f: Film, playlists: Playlist[]) => playlists.some((p) => p.kind === 'movie' && (p.wiki === f.page || (!p.wiki && nameKey(p.entity ?? '') === nameKey(f.title))))
/** Films worth offering in this language that have no playlist yet. */
export const featuredFilms = (language: string, playlists: Playlist[], n = 12): Film[] =>
  (FILMS[language as Lang] ?? FILMS.tamil).map(([page, year]) => ({ page, year, title: page.replace(/\s*\([^)]*\)\s*$/, ''), description: '', language: language in FILMS ? language : 'tamil' })).filter((f) => !isSaved(f, playlists)).slice(0, n)

const ASKING = /\b(movies?|films?|cinema|padam|songs?|soundtracks?|ost|album|music|paatu|paattu|pattu|padal|padalgal|full|all|from|play)\b/gi
/** The film name inside a search ("leo movie songs" is "leo"), or null when the search is about a mood or a person. */
export function filmAsked(query: string): string | null {
  const i = parseIntent(query)
  if (i.kind !== 'name' || !i.terms.length || (i.known && !i.wantMovie)) return null
  const name = normalizeQuery(query).replace(ASKING, ' ').replace(/\s+/g, ' ').trim()
  return name.length > 1 ? name : null
}

/** The films above whose name sounds the same as this one. */
export const listed = (name: string): Film[] => Object.keys(FILMS).flatMap((l) => featuredFilms(l, [], 99)).filter((f) => nameKey(f.title) === nameKey(name))

const seen = new Map<string, Film[]>()
/** Looks the film up by name. A failed lookup throws and is not remembered. */
export async function filmsFor(name: string): Promise<Film[]> {
  const key = name.toLowerCase(); const hit = seen.get(key)
  if (hit) return hit
  let films = (await findFilms(name, { near: true })).slice(0, 4)
  if (!films.length) films = listed(name)                                    // its search misses some spellings ("vinnaithandi varuvaya")
  seen.set(key, films)
  return films
}

/** Makes (or opens) the film's playlist. When nothing on it can be played yet, one search looks for its songs in the background. */
export async function openFilm(film: Film): Promise<string | null> {
  const p = await soundtrackPlaylist(film)
  if (!p) return null
  if (!p.trackIds.length && webFetch() && canDiscover()) void fetchMissing(p.id, { quick: true }).catch(() => null)   // the playlist's page says how it went
  return p.id
}
