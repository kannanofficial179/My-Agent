import { LANGS, type Lang, type Mode } from './mood'

/** Artists the assistant knows by name, with the role their name usually means. Other names work through "songs by …". */
export type Role = 'composer' | 'singer'
export interface Artist { name: string; role: Role; re: RegExp }
const a = (name: string, role: Role, src: string): Artist => ({ name, role, re: new RegExp(`\\b(?:${src})(?![\\p{L}])`, 'iu') })
export const ARTISTS: Artist[] = [
  a('Harris Jayaraj', 'composer', 'harris(?:\\s*jaya?raj)?|haris\\s*jaya?raj'),
  a('Anirudh', 'composer', 'anirudh|aniruth|anirud'),
  a('A.R. Rahman', 'composer', 'a\\.?\\s*r\\.?\\s*ra[gh]?h?man|arr|rahman|rehman'),
  a('Yuvan Shankar Raja', 'composer', 'yuvan(?:\\s*shankar(?:\\s*raja)?)?|u1'),
  a('Ilaiyaraaja', 'composer', 'il+a?i?ya?\\s*ra+ja+|isaignani'),
  a('G.V. Prakash', 'composer', 'g\\.?\\s*v\\.?\\s*prakash(?:\\s*kumar)?'),
  a('Santhosh Narayanan', 'composer', 'santhosh\\s*narayanan|sana'),
  a('D. Imman', 'composer', '(?:d\\.?\\s*)?imm?an'),
  a('Devi Sri Prasad', 'composer', 'devi\\s*sri\\s*prasad|dsp'),
  a('Thaman', 'composer', 'thaman'),
  a('Vidyasagar', 'composer', 'vidya\\s*sagar'),
  a('Deva', 'composer', 'deva'),
  a('Sid Sriram', 'singer', 'sid\\s*sri\\s*ram'),
  a('Arijit Singh', 'singer', 'ari[jy]ith?(?:\\s*singh)?'),
  a('Shreya Ghoshal', 'singer', 'shreya(?:\\s*ghoshal)?'),
  a('S.P. Balasubrahmanyam', 'singer', 's\\.?\\s*p\\.?\\s*b|s\\.?\\s*p\\.?\\s*balasubra\\w+'),
  a('K.J. Yesudas', 'singer', '(?:k\\.?\\s*j\\.?\\s*)?yesudas'),
  a('Hariharan', 'singer', 'hariharan'),
  a('K.S. Chithra', 'singer', '(?:k\\.?\\s*s\\.?\\s*)?chith?ra'),
  a('Pradeep Kumar', 'singer', 'pradeep\\s*kumar'),
]
export const findArtist = (t: string): Artist | undefined => ARTISTS.find((x) => x.re.test(t))

export const GENRES = ['classical', 'carnatic', 'hindustani', 'jazz', 'rock', 'pop', 'hip hop', 'lofi', 'gaana', 'ghazal', 'qawwali']
export const langIn = (t: string): Lang | undefined => LANGS.find((l) => new RegExp(`\\b${l}\\b`, 'i').test(t))
const MOOD_WORDS: [Mode, RegExp][] = [
  ['mass', /\bmaa*ss?u?\b/], ['melody', /melod(y|ies|ious)/], ['romantic', /romantic|romance|\blove\b|kadhal/], ['sad', /\bsad\b|soga/],
  ['relax', /relax|calm|chill|peaceful|soothing/], ['kuthu', /kuthu/], ['folk', /\bfolk\b/], ['devotional', /devotional|bhakti|bakthi/], ['motivation', /motivat\w+/],
  ['party', /party|dance/], ['workout', /work ?out|\bgym\b/], ['instrumental', /instrumental|\bbgm\b/], ['feelgood', /feel[ -]?good|happy/], ['sleep', /sleep|lullaby/],
]
export const moodIn = (t: string): Mode | undefined => MOOD_WORDS.find(([, re]) => re.test(t))?.[0]

export interface Wanted { language?: Lang; mode?: Mode; artist?: string; genre?: string }
export type Request =
  | ({ kind: 'play'; single?: boolean } & Wanted)
  | ({ kind: 'add'; count?: number } & Wanted)
  | ({ kind: 'more'; count?: number; avoidHeard?: boolean } & Wanted)
  | ({ kind: 'refine' } & Wanted)
  | ({ kind: 'next' } & Wanted)
  | { kind: 'nth'; n: number }
  | { kind: 'count' }
  | { kind: 'shuffle' }
  | { kind: 'resume' }

const ORDINAL: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, last: -1 }
/** Words that say how to play, not what: whatever is left after removing them is an artist or a title. */
const FILLER = /\b(please|can|could|you|play|put|on|start|queue|add|more|some|a|an|the|me|my|to|from|by|of|songs?|music|tracks?|paatu|paattu|pattu|padal|hits|podu|pannu|venum|prepare|give|innum|inum|konjam|new|any|one|current|this)\b/g

/** Queue requests the mood parser does not cover: artists, genres, adding, refining, "more", "how many". Null when unclear. */
export function parseRequest(text: string): Request | null {
  const t = text.toLowerCase().replace(/[!?]+|\.+$/g, ' ').replace(/^\s*(hey |ok )?bobo[,\s]+/, '').replace(/\s+/g, ' ').trim()
  if (!t || /https?:|youtu\.?be|\b(playlist|favou?rites?|remind|task|note|alarm|timer|video|movie|episode|serial)\b/.test(t)) return null

  if (/^how many (songs|tracks)( are| do i have)?( there)?( left)? in (the |my |this )?queue$|^queue ?la ethana (songs?|paatu)/.test(t)) return { kind: 'count' }
  if (/^(please )?shuffle( this| the| my)?( current)? queue$|^shuffle( it| this)?$/.test(t)) return { kind: 'shuffle' }
  if (/^(please )?continue( playing)?$|^keep playing$|^continue pannu$/.test(t)) return { kind: 'resume' }
  { const m = /^(?:play )?(?:the )?(first|second|third|fourth|fifth|last) (?:one|song|track)$/.exec(t); if (m) return { kind: 'nth', n: ORDINAL[m[1]] } }
  if (/\b(avoid|skip|no)\b.*\b(already (heard|played)|heard before)\b/.test(t)) return { kind: 'more', avoidHeard: true }

  const artistKnown = findArtist(t)
  const genre = GENRES.find((g) => new RegExp(`\\b${g}\\b`).test(t))
  const language = langIn(t)
  const mode = moodIn(t)
  const by = /\b(?:songs?|music|hits) (?:by|of|from) ([\p{L}. ]{3,40})$/u.exec(t)?.[1]?.trim()
  const artist = artistKnown?.name ?? (by && !/^(my|the|this|that|last|yesterday)\b/.test(by) ? by.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : undefined)
  const wanted: Wanted = { ...(language ? { language } : {}), ...(mode ? { mode } : {}), ...(artist ? { artist } : {}), ...(genre ? { genre } : {}) }
  const specific = !!(language || artist || genre)
  const plural = /\b(songs|tracks|music|hits|melodies|paatugal)\b/.test(t)
  const count = Number(/\b(\d{1,2})\b/.exec(t)?.[1]) || undefined

  if (/^(make it|change (it )?to|switch to|konjam)\b/.test(t) && (mode || language) && !/\b(slow|soft|calm|energetic)(er)?$/.test(t)) return { kind: 'refine', ...wanted }
  if (/^(please )?(play )?(the )?next\b/.test(t) && (specific || mode)) return { kind: 'next', ...wanted }
  if (/^(please )?add\b|\badd (pannu|to (the |my )?queue)\b/.test(t) && (specific || mode)) return { kind: 'add', count, ...wanted }
  if (/^(please )?((give me|play|prepare) )?(some )?(more|innum)\b|\bmore (songs|melodies)\b/.test(t) && (plural || /\b(more|innum)( songs?)?$/.test(t) || specific || mode)) {
    if (/\b(energetic|energy|calmer|softer|slower)\b/.test(t)) return null
    if (/\b(innum|inum)\b/.test(t) && !specific) return null        // 'innum mass songs podu' asks for a fresh set
    return { kind: 'more', count, ...wanted }
  }

  const asks = /^(please |can you |could you )?(play|put on|start|queue|give me)\b|\b(podu|venum|kekkanum|play pannu)\b/.test(t)
  if (!asks || !specific) return null
  // "play Harris Jayaraj songs" is a queue; "play Anirudh's Hukum" is a song, which the title search handles.
  const rest = t.replace(artistKnown?.re ?? /$^/, ' ').replace(by ?? /$^/, ' ').replace(new RegExp(`\\b(${[...LANGS, ...GENRES].join('|')})\\b`, 'g'), ' ')
    .replace(/\b(mass|massu|melody|melodies|romantic|love|sad|soga|relaxing|relax|calm|chill|kuthu|folk|devotional|motivational|party|dance|workout|instrumental|happy|feel ?good|old|latest)\b/g, ' ')
    .replace(FILLER, ' ').replace(/[^\p{L}\p{N}]+/gu, '')
  if (rest) return null
  const single = !plural && /\b(a|one|any|oru)\b.*\b(song|track|paatu)\b/.test(t)
  if (!plural && !single && !genre && !/\b(paatu|padal)\b/.test(t)) return null
  return { kind: 'play', ...(single ? { single } : {}), ...wanted }
}
