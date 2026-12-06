import type { Track } from '@/db/types'

/**
 * Mood understanding for the personal DJ.
 * Honest by design: a track's mood is ESTIMATED from the words in its title / artist / album / file name (and your own history).
 * Hobbay does not listen to the audio, so tempo and energy are not measured. Tracks with no matching word are never claimed to match.
 */
export type Mode = 'feelgood' | 'mass' | 'melody' | 'romantic' | 'sad' | 'relax' | 'sleep' | 'workout' | 'focus' | 'party' | 'travel' | 'devotional' | 'nostalgia' | 'instrumental' | 'surprise'
export type Energy = 'high' | 'mid' | 'low'

interface ModeDef { label: string; energy: Energy; words: RegExp; avoid?: RegExp; /** modes whose words also count, at half weight */ near?: Mode[] }
export const MODES: Record<Mode, ModeDef> = {
  feelgood: { label: 'Feel-Good', energy: 'mid', words: /\b(happy|feel ?good|good ?vibes?|smile|joy|sunshine|cheer|fun|uplift|sweet|vaadi|dance|best days?|walking on|santhosham|mood)\b/i, avoid: /\b(sad|cry|tears|alone|lonely|goodbye|pain|broken|sorry)\b/i, near: ['melody', 'party'] },
  mass: { label: 'Mass', energy: 'high', words: /\b(mass|massu|theri|thalapathy|thala|vera level|kaththi|kathi|master|vikram|beast|jailer|leo|rowdy|villain|thug|boss|mersal|bgm|theme|intro|punch|hero|saamy|aaluma|arabic kuthu|vaathi|coming|ruler|king|power|thunder|fire)\b/i, avoid: /\b(lullaby|sleep|calm|relax|sad|soft)\b/i, near: ['workout', 'party'] },
  melody: { label: 'Melody', energy: 'low', words: /\b(melody|melodious|melodic|unplugged|acoustic|soft|gentle|evergreen|nenjame|uyire|anbe|kannamma|kanne|ennodu|raja|rahman|ilayaraja|illayaraja|harris|sid sriram|yuvan)\b/i, avoid: /\b(mass|dj|remix|beast|rowdy)\b/i, near: ['romantic', 'nostalgia'] },
  romantic: { label: 'Romantic', energy: 'low', words: /\b(love|kadhal|kaadhal|romantic|romance|ishq|pyaar|heart|kiss|kanmani|anbe|uyire|nenjame|valentine|forever|together|munbe|vaa)\b/i, near: ['melody'] },
  sad: { label: 'Sad', energy: 'low', words: /\b(sad|sorry|tears?|pain|broken|kanneer|vali|separation|goodbye|alone|lonely|miss(ing)? you|cry|heartbreak|breakup|soga|sogam|lost|without you)\b/i, avoid: /\b(party|dance|mass|happy)\b/i, near: ['melody'] },
  relax: { label: 'Relax', energy: 'low', words: /\b(relax(ing|ed)?|calm|chill|peaceful|soothing|lofi|lo-fi|ambient|soft|piano|acoustic|slow|evening|rain|nature|meditation|serene|gentle|unwind)\b/i, avoid: /\b(mass|dj|remix|party|beast|rowdy|fire)\b/i, near: ['sleep', 'instrumental'] },
  sleep: { label: 'Sleep', energy: 'low', words: /\b(sleep|sleeping|lullaby|dream|dreams|night|thaalattu|thalattu|bedtime|moon|ambient|calm|rain|white noise|delta)\b/i, avoid: /\b(mass|dj|remix|party|beast|rowdy|fire|dance)\b/i, near: ['relax'] },
  workout: { label: 'Workout', energy: 'high', words: /\b(workout|gym|pump|run(ning)?|power|fire|beast|energy|energetic|train(ing)?|fight|fit|cardio|lift|warrior|champion|eye of the tiger|stronger|thunder)\b/i, avoid: /\b(lullaby|sleep|sad|calm|soft)\b/i, near: ['mass', 'party'] },
  focus: { label: 'Focus', energy: 'low', words: /\b(focus|study|concentrat(e|ion)|lofi|lo-fi|deep work|work|instrumental|ambient|piano|flow|brain|coding|reading)\b/i, avoid: /\b(party|dj|remix|mass)\b/i, near: ['instrumental', 'relax'] },
  party: { label: 'Party', energy: 'high', words: /\b(party|dance|club|dj|remix|kuthu|dhol|disco|edm|groove|dancefloor|night out|bass|vaathi|aaluma|arabic kuthu|bhangra)\b/i, avoid: /\b(lullaby|sleep|sad|calm)\b/i, near: ['mass', 'feelgood'] },
  travel: { label: 'Travel', energy: 'mid', words: /\b(travel|road|journey|drive|driving|highway|ride|trip|payanam|vandi|car|ooty|flight|adventure|wanderlust)\b/i, near: ['feelgood', 'melody'] },
  devotional: { label: 'Devotional', energy: 'low', words: /\b(devotional|bhakti|bakthi|god|amman|murugan|vinayagar|ganesh|ganapathi|shiva|siva|krishna|perumal|bhajan|slokam|shlokam|kandha sasti|kanda sashti|ayyappan|hanuman|rama|lakshmi|durga|temple|aarti|suprabhatam|mantra|chalisa|saibaba)\b/i },
  nostalgia: { label: 'Nostalgia', energy: 'mid', words: /\b(old|classic|golden|retro|evergreen|90s|80s|70s|60s|nostalgi\w*|ilayaraja|illayaraja|mgr|sivaji|ssr|kishore|rafi|kj yesudas|spb|janaki|msv|tms|vintage|throwback)\b/i, near: ['melody'] },
  instrumental: { label: 'Instrumental', energy: 'low', words: /\b(instrumental|bgm|karaoke|theme|flute|violin|piano|veena|guitar|saxophone|orchestra|score|background)\b/i, near: ['focus', 'relax'] },
  surprise: { label: 'Surprise Me', energy: 'mid', words: /$^/ },
}
export const MODE_LIST = Object.keys(MODES) as Mode[]
export const modeLabel = (m: Mode) => MODES[m].label

const LANG: Record<string, RegExp> = {
  tamil: /[஀-௿]|\btamil\b|\b(anirudh|rahman|ilayaraja|illayaraja|yuvan|harris jayaraj|sid sriram|gv prakash|dhanush|thalapathy|vijay|ajith|rajini|kamal|vairamuthu|sivakarthikeyan|santhosh narayanan|imman|dhina)\b/i,
  english: /\b(english|ed sheeran|taylor swift|weeknd|coldplay|eminem|adele|bruno mars|justin bieber|imagine dragons|billie eilish|drake|rihanna|maroon 5|dua lipa|post malone)\b/i,
  hindi: /[ऀ-ॿ]|\bhindi\b|\b(arijit|bollywood|kishore kumar|lata|rafi|shreya ghoshal|atif|neha kakkar|badshah)\b/i,
  telugu: /[ఀ-౿]|\btelugu\b|\b(devi sri prasad|dsp|thaman|sid sriram|allu arjun)\b/i,
  malayalam: /[ഀ-ൿ]|\bmalayalam\b/i,
}
export type Lang = keyof typeof LANG
export const LANGS = Object.keys(LANG) as Lang[]
const textOf = (t: Track) => `${t.title} ${t.artist ?? ''} ${t.album ?? ''} ${(t.fileName ?? '').replace(/\.[a-z0-9]+$/i, '')}`.replace(/[_\-.]+/g, ' ')

export function trackLanguage(t: Track): Lang | null { const x = textOf(t); return LANGS.find((l) => LANG[l].test(x)) ?? null }

/** Estimated fit (0 = no evidence) of one track for a mode, with the words that caused it. */
export function classifyTrack(t: Track, mode: Mode): { score: number; evidence: string[] } {
  const d = MODES[mode]; const x = textOf(t); const ev: string[] = []
  const own = x.match(new RegExp(d.words.source, 'gi')) ?? []
  own.forEach((w) => ev.push(w.toLowerCase()))
  let score = own.length * 3
  for (const n of d.near ?? []) { const m = x.match(new RegExp(MODES[n].words.source, 'gi')) ?? []; if (m.length) { score += m.length; m.forEach((w) => ev.push(w.toLowerCase())) } }
  if (d.avoid?.test(x)) score -= 4
  // related-mood words only help rank tracks that already have a word of their own for this mood
  if (!own.length) return { score: 0, evidence: [] }
  return { score: score > 0 ? score : 0, evidence: [...new Set(ev)] }
}
/** The modes a track plausibly belongs to (estimated), best first. */
export function classifyMood(t: Track): { mode: Mode; score: number; evidence: string[] }[] {
  return MODE_LIST.filter((m) => m !== 'surprise').map((m) => ({ mode: m, ...classifyTrack(t, m) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
}

export interface QueueOptions {
  mode: Mode; limit?: number; language?: Lang
  /** "more energetic" / "calmer": prefer tracks of that estimated energy among the matches */
  boost?: 'energetic' | 'calmer'
  history?: { trackId: string; at: number }[]
  dislikes?: string[]; exclude?: string[]; now?: number; rng?: () => number
}
export interface QueuePlan { tracks: Track[]; matched: number; mode: Mode; language?: Lang; shortfall: number; alternatives: Track[]; estimated: true; note?: string }

/** Rank the songs that really are in the library. Never invents tracks; says so when there are too few matches. */
export function buildQueue(all: Track[], o: QueueOptions): QueuePlan {
  const limit = o.limit ?? 20; const now = o.now ?? Date.now(); const rng = o.rng ?? Math.random
  const bad = new Set(o.dislikes ?? []); const ex = new Set(o.exclude ?? [])
  const pool = all.filter((t) => !bad.has(t.id) && !ex.has(t.id))
  const lastPlayed = new Map<string, number>(); for (const h of o.history ?? []) lastPlayed.set(h.trackId, Math.max(lastPlayed.get(h.trackId) ?? 0, h.at))
  const inLang = (t: Track) => !o.language || trackLanguage(t) === o.language
  const wantHigh = o.boost === 'energetic', wantLow = o.boost === 'calmer'
  const extra = (t: Track) => {
    let b = (t.favourite ? 1.5 : 0) + Math.min(2, Math.log2(1 + t.playCount) * 0.6)
    const lp = lastPlayed.get(t.id) ?? t.lastPlayedAt; if (lp && now - lp < 20 * 60_000) b -= 3      // not the same song again right away
    if (wantHigh) b += classifyTrack(t, 'mass').score * 0.5 + classifyTrack(t, 'workout').score * 0.3
    if (wantLow) b += classifyTrack(t, 'relax').score * 0.5 + classifyTrack(t, 'melody').score * 0.3
    return b + rng() * 0.4                                                                          // variety between sessions
  }
  let scored: { t: Track; s: number }[]
  if (o.mode === 'surprise') scored = pool.filter(inLang).map((t) => ({ t, s: 1 + extra(t) + (t.playCount === 0 ? 1 : 0) }))
  else scored = pool.filter(inLang).map((t) => ({ t, s: classifyTrack(t, o.mode).score })).filter((x) => x.s > 0).map((x) => ({ t: x.t, s: x.s + extra(x.t) }))
  // a language / "old hits" request with no mood word: any track of that language counts
  scored.sort((a, b) => b.s - a.s)
  const seen = new Set<string>(); const tracks: Track[] = []
  for (const { t } of scored) { const k = `${t.title.toLowerCase()}|${(t.artist ?? '').toLowerCase()}`; if (seen.has(t.id) || seen.has(k)) continue; seen.add(t.id); seen.add(k); tracks.push(t); if (tracks.length >= limit) break }
  const matched = tracks.length
  const alternatives = matched >= Math.min(limit, 5) ? [] : [...pool].filter((t) => !seen.has(t.id)).sort((a, b) => (b.favourite ? 1 : 0) - (a.favourite ? 1 : 0) || b.playCount - a.playCount).slice(0, 8)
  return { tracks, matched, mode: o.mode, language: o.language, shortfall: Math.max(0, Math.min(limit, 5) - matched), alternatives, estimated: true,
    note: 'Mood is estimated from song titles, artists and your listening history — Hobbay does not measure the audio.' }
}
