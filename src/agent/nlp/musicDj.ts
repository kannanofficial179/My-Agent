import { collapse, hasTamil, tamilToLatin } from './thanglish'
import type { Mode, Lang } from '@/music/mood'

/** Understands DJ / queue / sleep-timer requests in English, Tamil and Thanglish. Conservative: returns null unless the meaning is clear. */
export type DjCommand =
  | { kind: 'mood'; mode: Mode; language?: Lang; play: boolean; count?: number; add?: boolean; fresh?: boolean; lang: 'en' | 'thanglish' }
  | { kind: 'feedback'; verdict: 'yes' | 'no'; mode?: Mode; lang: 'en' | 'thanglish' }
  | { kind: 'boost'; boost: 'energetic' | 'calmer'; lang: 'en' | 'thanglish' }
  | { kind: 'similar'; praise?: boolean; lang: 'en' | 'thanglish' }
  | { kind: 'history'; lang: 'en' | 'thanglish' }
  | { kind: 'continue'; lang: 'en' | 'thanglish' }
  | { kind: 'sleep'; sleepKind: 'time' | 'track' | 'queue'; minutes?: number; atClock?: { h: number; m: number }; alsoPlay: boolean; lang: 'en' | 'thanglish' }
  | { kind: 'sleep_extend'; minutes: number; lang: 'en' | 'thanglish' }
  | { kind: 'sleep_cancel'; lang: 'en' | 'thanglish' }
  | { kind: 'sleep_status'; lang: 'en' | 'thanglish' }
  | { kind: 'queue_show'; lang: 'en' | 'thanglish' }
  | { kind: 'next_info'; lang: 'en' | 'thanglish' }
  | { kind: 'remove_current'; lang: 'en' | 'thanglish' }
  | { kind: 'repeat'; mode: 'one' | 'all' | 'off'; lang: 'en' | 'thanglish' }
  | { kind: 'skip'; lang: 'en' | 'thanglish' }
  | { kind: 'stop'; lang: 'en' | 'thanglish' }
  | { kind: 'block'; lang: 'en' | 'thanglish' }

const MOODS: [Mode, RegExp][] = [
  ['feelgood', /feel[\s-]?good|\bvibe (songs?|music|paatu)|good vibes?|\bvib(e|ing)\b(?=.*(songs?|music|paatu))|happy (songs|music|mood)|santhosha?m|uplifting/],
  ['mass', /\bmaa*s+u?\b|vera level|theri (songs|music)|high energy|power(ful)? (songs|music)|energetic (tamil |hindi |telugu )?songs/],
  ['romantic', /romantic|romance|\blove\b(?=.*(songs?|music|paatu))|kad?haa?l (songs|paatu|padal)|love songs?/],
  ['melody', /melod(y|ies|ious)/],
  ['sad', /\bsad\b|soga|sogam|kanneer|heartbreak|breakup/],
  ['sleep', /sleep (mode|songs|music)|lullaby|thooga?m|thoonga|thalattu|\bsleep\b(?!.*timer)/],
  ['relax', /relax|peaceful|calm|chill|soothing|amaidhi|nimmathi|slow songs/],
  ['workout', /work[\s-]?out|\bgym\b|exercise/],
  ['focus', /\bfocus\b|study|concentrat|padikka/],
  ['kuthu', /kuth?u|gaana (songs|paatu)/],
  ['folk', /\bfolk\b|naattu ?pura|nattu ?pura/],
  ['motivation', /motivat|inspir(e|ing|ational) (songs|music)/],
  ['party', /party|dance|\bdj\b/],
  ['travel', /travel|road ?trip|journey|long drive|payanam/],
  ['devotional', /devotional|bhakti|bakthi|god songs|saami|samy songs|ayyappan|murugan/],
  ['nostalgia', /nostalgi|old (tamil |english |hindi )?(hits|songs|music|melod)|pazhaya|90'?s|80'?s|retro|golden/],
  ['instrumental', /instrumental|\bbgm\b/],
  ['surprise', /surprise me|any (good )?songs|random (songs|music)|something good/],
]
const LANGS: [Lang, RegExp][] = [['tamil', /\btamil\b/], ['english', /\benglish\b/], ['hindi', /\bhindi\b/], ['telugu', /\btelugu\b/], ['malayalam', /\bmalayalam\b/]]
const THANGLISH = /\b(venum|vendum|podu|pannu|panni|pannidu|pannitu|kekkanum|kekka|kettu|irukku|irukkura|konjam|innum|inum|indha|intha|enakku|nalla|paatu|pattu|padal|la|ah|nirutthu|niruthu|mudinja|mudinchu|adutha|aduthu|maari|mari|sollu|kudu)\b/

const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, sixty: 60, an: 1, a: 1, half: 0.5, oru: 1, rendu: 2, moonu: 3, naalu: 4, anju: 5, aaru: 6, ezhu: 7, ettu: 8, onbadhu: 9, pathu: 10, 'ippadi': 0 }
function minutesIn(t: string): number | undefined {
  const m = t.match(/(\d+(?:\.\d+)?|half|an?|one|two|three|four|five|ten|fifteen|twenty|thirty|forty[- ]five|forty|sixty|oru|rendu|moonu|naalu|anju)\s*(?:and a half\s*)?(hours?|hrs?|hr|mani ?neram|minutes?|mins?|min|nimisham|nimidam)\b/)
  if (!m) return /\bhalf an hour\b|\bara mani\b/.test(t) ? 30 : undefined
  const raw = m[1].replace('-', ' '); const n = /^\d/.test(raw) ? Number(raw) : NUM_WORDS[raw]; if (n === undefined || !n) return undefined
  const hour = /^h|mani/.test(m[2]); return Math.round(n * (hour ? 60 : 1))
}

export function parseDj(textIn: string): DjCommand | null {
  const text0 = hasTamil(textIn) ? tamilToLatin(textIn) : textIn
  const t = text0.toLowerCase().replace(/[!?.]+/g, ' ').replace(/\s+/g, ' ').trim(); if (!t) return null
  const lang: 'en' | 'thanglish' = THANGLISH.test(t) || hasTamil(textIn) ? 'thanglish' : 'en'
  const c = collapse(t.replace(/\s+/g, ''))      // spelling-tolerant haystack: letters only, repeats merged
  const has = (re: RegExp) => re.test(t)
  const musicWord = has(/\b(music|songs?|paatu|paattu|paadal|pattu|padal|playlist|queue|track|tune|audio)\b/) || /paat|song|music/.test(c)

  // ---- sleep timer ---------------------------------------------------------------------------------------------------
  if (/^(sleep time|sleep timer)$/.test(t)) return { kind: 'sleep_status', lang }
  const timerWord = has(/\btimer\b/) || has(/sleep mode/)
  const stopWord = has(/\bstop|nirutt?hu|nirutthidu|off\b|kill|end\b/) || /nirutt?h|stopp?(a|u)n?n?i?du|stoppannu/.test(c)
  if (timerWord && has(/cancel|remove|off|venam|vendam|clear|delete|disable|stop (the )?timer/) && !has(/extend|add|increase|koodu/)) return { kind: 'sleep_cancel', lang }
  if (has(/sleep mode (off|cancel|deactivate)/)) return { kind: 'sleep_cancel', lang }
  if (timerWord && has(/extend|add|increase|koodu|innum|more|another/) && minutesIn(t)) return { kind: 'sleep_extend', minutes: minutesIn(t)!, lang }
  if (timerWord && has(/extend|increase|koodu|more/)) return { kind: 'sleep_extend', minutes: 15, lang }
  if (has(/(timer|sleep).*(how (much|long)|enna|evlo|evvalavu|left|remaining|status)|how (much|long).*(timer|left)|time left/) && (timerWord || has(/sleep/))) return { kind: 'sleep_status', lang }
  if (has(/sleep mode|sleep timer/) && !has(/songs|music (podu|play)/) ) return { kind: 'sleep', sleepKind: 'time', minutes: minutesIn(t) ?? 30, alsoPlay: false, lang }
  // "stop after this song / playlist"
  if (stopWord && has(/(after|once|when) (this|the|current) (song|track)|indha song mudinja|intha song mudinja|ithu mudinja|indha paatu mudinja/)) return { kind: 'sleep', sleepKind: 'track', alsoPlay: false, lang }
  if (stopWord && (has(/(after|once|when) (this|the) (playlist|queue|album)|(playlist|queue) (is )?(over|finish|ends?|done|mudinja)|playlist mudinja|queue mudinja/) || /(playlist|queue)mudinj/.test(c))) return { kind: 'sleep', sleepKind: 'queue', alsoPlay: false, lang }
  const mins = minutesIn(t)
  if (mins && (stopWord || has(/sleep/)) && (musicWord || has(/\bla\b|\bin\b|after|kulla|apram/)) && !has(/\bnext\b|\badd\b/)) {
    return { kind: 'sleep', sleepKind: 'time', minutes: mins, alsoPlay: has(/\bplay|podu|pannitu|pannitta|poattu/) && !/^stop/.test(t), lang }
  }
  // "one hour music play pannu" (play for a duration, then stop)
  if (mins && has(/\bplay|podu|pannu|ketkanum|kekkanum/) && musicWord && !stopWord) return { kind: 'sleep', sleepKind: 'time', minutes: mins, alsoPlay: true, lang }
  // "night 11 ku music stop pannanum"
  { const m = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|ku|manikku|mani ku|o'?clock)?\b/)
    if (m && stopWord && musicWord && !mins && !has(/\bnext\b/)) {
      let h = Number(m[1]); const mm = Number(m[2] ?? 0); const mer = m[3]
      if (h >= 1 && h <= 12 && (mer === 'pm' || (mer !== 'am' && /night|ravu|iravu|evening|maalai/.test(t) && h < 12))) h = h === 12 ? 12 : h + 12
      if (mer === 'am' && h === 12) h = 0
      if (h <= 23) return { kind: 'sleep', sleepKind: 'time', atClock: { h, m: mm }, alsoPlay: false, lang }
    }
  }

  // ---- queue / transport ---------------------------------------------------------------------------------------------
  if (has(/next (enna|what)( song| paatu)?|adutha (paatu|song) enna|what('?s| is) (the )?next|next song enna|what plays next/)) return { kind: 'next_info', lang }
  if (has(/(queue|queue-?la|queue la)\b.*(enna|what|show|irukku|list)|what('?s| is) in (the |my )?queue|show (the |my )?queue|upcoming/)) return { kind: 'queue_show', lang }
  if (has(/(indha|intha|this|current) (song|paatu|track).*(remove|delete|neekku|vendam)|remove (this|that|current) (song|track)/)) return { kind: 'remove_current', lang }
  if (has(/(last|this|indha|intha|ithe) (song|paatu|track)? ?repeat|repeat (this|that|the last|one|current)|repeat one|oru (song|paatu) repeat/)) return { kind: 'repeat', mode: 'one', lang }
  if (has(/repeat (all|queue|playlist)/)) return { kind: 'repeat', mode: 'all', lang }
  if (has(/repeat (off|stop)|no repeat|repeat vendam/)) return { kind: 'repeat', mode: 'off', lang }
  if (has(/^(next|skip)( song| track| paatu)?$|(indha|intha) (song|paatu).*skip|skip (this|pannu)|adutha (paatu|song)( podu| play)?$|skip (this )?(song|track)/)) return { kind: 'skip', lang }
  if (has(/^stop (the )?(music|song|songs|playback)$|^music (stop|nirutthu|niruthu|off)|music nirutt?h(u|idu)/) && !mins) return { kind: 'stop', lang }
  if (has(/same (mood|vibe)|continue|same maari|mood-?la continue/) && (musicWord || has(/mood|vibe/))) return { kind: 'continue', lang }

  if (has(/(don'?t|do not|never) play (this|that)( song| track)?( again)?|(indha|intha) (song|paatu) (podadha|podatha|podaadha|venave venam)/)) return { kind: 'block', lang }
  if (/^not (this|that) (type|kind)( of songs?)?$|^(indha|intha) (maari|mari|type) (venam|vendam)$/.test(t)) return { kind: 'feedback', verdict: 'no', lang }
  if (/^(more|more songs|same mood|innum|innum podu)$/.test(t)) return { kind: 'continue', lang }
  if (/(indha|intha|same) mood.*(vera|different)|^(vera|different) (songs?|paatu) (kudu|podu)$/.test(t)) return { kind: 'continue', lang }
  if (/\b(play )?(something )?(softer|calmer)\b/.test(t)) return { kind: 'boost', boost: 'calmer', lang }
  { const fm = MOODS.find(([, re]) => re.test(t)) ?? MOODS.find(([m]) => new RegExp(`\\b${m}\\b`).test(t))
    if (fm && /^(this|that|idhu|ithu)( song| track| paatu)? is (a |an )?(perfect|good|great|apt|nice) for /.test(t)) return { kind: 'feedback', verdict: 'yes', mode: fm[0], lang }
    if (fm && /^(this|that) is (a |an )?[a-z -]{3,16} (song|track|paatu)$/.test(t) && !/\bnot\b/.test(t)) return { kind: 'feedback', verdict: 'yes', mode: fm[0], lang }
  }
  // ---- feedback on the song that is playing ("idhu mass song illa") — must come before any mood parsing, it contains a mood word
  { const fm = MOODS.find(([, re]) => re.test(t))
    const neg = !!fm && has(/\b(illa|illai|alla|ille|not|isn'?t)\b/) && has(/\b(idhu|ithu|indha|intha|this|that|it)\b/) && !has(/\b(podu|play|venum|add)\b/)
    if (neg || has(/not (a |the )?(mass|melody|romantic|sad|relax|party|feel ?good|workout|focus)/) && has(/(idhu|ithu|this|that|it)/)) return { kind: 'feedback', verdict: 'no', mode: fm?.[0], lang }
    if (fm && has(/^(idhu|ithu|indha|intha|this)( song| paatu)? .{0,18}?[- ]?(ah|a) iruk+u$/) && !has(/(podu|play|venum|maari|mari)/)) return { kind: 'feedback', verdict: 'yes', mode: fm[0], lang }
    if (fm && has(/(idhu|ithu|indha|intha|this)( song| paatu)? (is |)?(a )?(mass|melody|romantic|sad|relax|party|feel ?good|workout|focus)( song| paatu)? (dhaan|than|tha[an]|thaan|aana song|song)?$/) && !has(/(podu|play|venum)/)) return { kind: 'feedback', verdict: 'yes', mode: fm[0], lang }
  }
  if (has(/(super|semma|nalla|nalladhu|good|great|love|awesome|vera level).*(idhu|ithu|indha|intha|this|it)( song| paatu)? (maari|mari|like)|(idhu|ithu|this|it) (maari|mari|like).*(songs?|paatu)/) && !has(/mass songs|melody songs/)) return { kind: 'similar', praise: has(/super|semma|nalla|good|great|love|awesome/), lang }
  // "innum mass songs podu" / "another mass queue": a different set for the same mood, not a tweak of the current one
  { const fm = MOODS.find(([, re]) => re.test(t)); const asks = has(/(podu|play|venum|pannu|kekkanum|queue|ready)/)
    if (fm && asks && has(/(innum|inum|again|another|different|vera|maaththi|marubadi|new)/) && !has(/(add|serthu|sethu)/) && !/(innum|inum|another|add|more) +\d+/.test(t)) return { kind: 'mood', mode: fm[0], language: LANGS.find(([, re]) => re.test(t))?.[0], play: true, fresh: true, lang }
  }
  if (/^(innum |inum )?(vera|different|other|more) (songs?|paatu)( venum| podu| play pannu)?$/.test(t)) return { kind: 'continue', lang }
  // ---- follow-ups that change the running session --------------------------------------------------------------------
  if (has(/(innum|inum|more|konjam|little|bit) (more )?(energetic|energy|high energy|fast|mass|upbeat|thuruthuru|vera level)/) || has(/energetic|upbeat/) && has(/innum|more|konjam|venum/)) return { kind: 'boost', boost: 'energetic', lang }
  if (has(/(innum|inum|more|konjam|little|bit) (more )?(calm|relax|slow|soft|peaceful|mellow|amaidhi)(?!\s*(songs?|music|paatu|padal))|music (konjam )?slow|slow (pannu|aa)/) && !has(/slow songs? (venum|podu|play)/)) return { kind: 'boost', boost: 'calmer', lang }
  if (has(/(indha|intha|this|that) (song|paatu|track) (maari|mari|like)|songs? like this|similar (songs|to this)|(indha|intha) (song|paatu) maari/)) return { kind: 'similar', lang }
  if (has(/last time|previous(ly)?|recent(ly)? (played|panna)|panna (songs|paatu)|play panna songs/) && musicWord) return { kind: 'history', lang }

  // ---- mood / category request ---------------------------------------------------------------------------------------
  const wantsVerb = has(/\b(play|put on|start|queue|podu|potu|pannu|venum|vendum|kekkanum|kekka|kettu|ketkanum|ready|mode|suggest|kudu)\b/) || /podu|venum|pann|kekk|ketk/.test(c)
  const mood = MOODS.find(([, re]) => re.test(t))
  const language = LANGS.find(([, re]) => re.test(t))?.[0]
  const notDj = /https?:\/\/|youtu\.?be|www\./.test(t) || has(/\b(playlist|session|pomodoro|favou?rites?|reminder|remind|alarm|task|note|workflow|automation)\b/) || has(/\bfocus (timer|session)\b/)
  if (mood && !notDj && (wantsVerb || musicWord || has(/mode/) || mood[0] === 'surprise')) {
    const count = t.match(/(?:innum|inum|another|add|more)\s+(\d+)/)?.[1]
    const add = has(/\badd\b|innum|inum|more|serthu|sethu/) && !!count
    return { kind: 'mood', mode: mood[0], language, play: !has(/\b(prepare|ready pannu|queue only|just queue)\b/) || has(/\bplay|podu/), count: count ? Number(count) : undefined, add, fresh: has(/(innum|inum|again|another|different|vera)/) && !add, lang }
  }
  if (language && wantsVerb && musicWord && has(/hits|songs|music|paatu/)) return { kind: 'mood', mode: has(/old|pazhaya|classic/) ? 'nostalgia' : 'surprise', language, play: true, lang }
  return null
}
