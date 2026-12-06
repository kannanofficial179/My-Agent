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
const textOf = (t: Track) => `${t.title} ${t.artist ?? ''} ${t.album ?? ''} ${t.genre ?? ''} ${t.language ?? ''} ${(t.tags ?? []).join(' ')} ${(t.fileName ?? '').replace(/\.[a-z0-9]+$/i, '')}`.replace(/[_\-.]+/g, ' ')

export function trackLanguage(t: Track): Lang | null { const own = (t.language ?? '').toLowerCase() as Lang; if (LANGS.includes(own)) return own; const x = textOf(t); return LANGS.find((l) => LANG[l].test(x)) ?? null }

/** Estimated fit (0 = no evidence) of one track for a mode, with the evidence. The user's own correction always wins; tempo (BPM) is used only when the track has one. */
export function classifyTrack(t: Track, mode: Mode): { score: number; evidence: string[]; nearOnly?: number } {
  const verdict = t.userMoods?.[mode]
  if (verdict === 'no') return { score: 0, evidence: ['you said no'] }
  const d = MODES[mode]; const x = textOf(t); const ev: string[] = []
  const own = x.match(new RegExp(d.words.source, 'gi')) ?? []
  own.forEach((w) => ev.push(w.toLowerCase()))
  let score = own.length * 3
  if (t.bpm) {                                                      // measured/entered tempo: real evidence about energy
    if (d.energy === 'high' && t.bpm >= 115) { score += 3; ev.push(`${t.bpm} bpm`) } else if (d.energy === 'low' && t.bpm <= 95) { score += 3; ev.push(`${t.bpm} bpm`) } else if ((d.energy === 'high' && t.bpm <= 85) || (d.energy === 'low' && t.bpm >= 125)) score -= 4
  }
  let near = 0
  for (const n of d.near ?? []) { const m = x.match(new RegExp(MODES[n].words.source, 'gi')) ?? []; near += m.length }
  if (d.avoid?.test(x)) score -= 4
  if (verdict === 'yes') return { score: Math.max(score, 0) + 6, evidence: [...ev, 'you said yes'] }
  if (score <= 0 || !own.length && !(t.bpm && score > 0)) return { score: 0, evidence: [], nearOnly: near > 0 && !d.avoid?.test(x) ? near : 0 }
  return { score: score + near * 0.5, evidence: [...new Set(ev)] }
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
  /** How many of the most recently played tracks to keep out when there are enough alternatives (default 20). */
  recentWindow?: number
  /** The song that is playing now: never repeated unless nothing else fits. */
  currentId?: string
  /** Songs from the previous queue ("innum …" asks for a different set). */
  avoid?: string[]
  dislikes?: string[]; exclude?: string[]; now?: number; rng?: () => number
}
export interface QueuePlan { tracks: Track[]; matched: number; mode: Mode; language?: Lang; shortfall: number; alternatives: Track[]; nearby: Track[]; estimated: true; relaxed: boolean; note?: string }

/**
 * Rank the songs that really are in the library, then pick a varied queue.
 * Relevance decides who is eligible and the order of tiers; randomness only chooses among near-equal candidates, so the same request
 * does not return the same first song every time. Recently played songs, the current song and the previous queue are held back
 * whenever enough other suitable songs exist (relevance is never sacrificed to find them). Never invents tracks.
 */
export function buildQueue(all: Track[], o: QueueOptions): QueuePlan {
  const limit = o.limit ?? 20; const now = o.now ?? Date.now(); const rng = o.rng ?? Math.random
  const bad = new Set(o.dislikes ?? []); const ex = new Set(o.exclude ?? [])
  const pool = all.filter((t) => !bad.has(t.id) && !ex.has(t.id))
  const lastPlayed = new Map<string, number>(); for (const h of o.history ?? []) lastPlayed.set(h.trackId, Math.max(lastPlayed.get(h.trackId) ?? 0, h.at))
  const recent = new Set([...lastPlayed].sort((a, b) => b[1] - a[1]).slice(0, o.recentWindow ?? 20).map(([id]) => id))
  const avoid = new Set(o.avoid ?? [])
  const inLang = (t: Track) => !o.language || trackLanguage(t) === o.language
  const wantHigh = o.boost === 'energetic', wantLow = o.boost === 'calmer'
  const base = (t: Track) => {
    let b = (t.favourite ? 1 : 0) + Math.min(1.5, Math.log2(1 + t.playCount) * 0.4)
    if (wantHigh) b += classifyTrack(t, 'mass').score * 0.5 + classifyTrack(t, 'workout').score * 0.3
    if (wantLow) b += classifyTrack(t, 'relax').score * 0.5 + classifyTrack(t, 'melody').score * 0.3
    return b
  }
  let cands: { t: Track; rel: number }[]; let nearby: Track[] = []
  if (o.mode === 'surprise') cands = pool.filter(inLang).map((t) => ({ t, rel: 3 + (t.playCount === 0 ? 1 : 0) }))
  else {
    cands = []
    for (const t of pool.filter(inLang)) { const c = classifyTrack(t, o.mode); if (c.score > 0) cands.push({ t, rel: c.score }); else if (c.nearOnly) nearby.push(t) }
  }
  // 1. dedupe by identity and by title+artist
  const seen = new Set<string>(); cands = cands.filter(({ t }) => { const k = `${t.title.toLowerCase()}|${(t.artist ?? '').toLowerCase()}`; if (seen.has(t.id) || seen.has(k)) return false; seen.add(t.id); seen.add(k); return true })
  const total = cands.length
  // 2. hold back the current song, the previous queue and recently played songs — only while enough suitable songs remain
  const need = Math.min(limit, 5)
  let relaxed = false
  let eligible = cands
  for (const held of [(t: Track) => t.id === o.currentId, (t: Track) => avoid.has(t.id), (t: Track) => recent.has(t.id)]) {
    const next = eligible.filter(({ t }) => !held(t))
    if (next.length >= need) eligible = next                       // enough other suitable songs: leave these out
    else if (next.length < eligible.length) relaxed = true         // too few matches to leave them out: keep (ranked lower)
  }
  // the current song is excluded even in a small library, as long as something else matches
  if (o.currentId && eligible.length > 1) eligible = eligible.filter(({ t }) => t.id !== o.currentId)
  // 3. pick: relevance bands with randomness inside the band, and a gentle limit on the same artist back-to-back
  const picked: Track[] = []; const artists = new Map<string, number>(); let rest = eligible.map((e) => ({ t: e.t, adj: e.rel + base(e.t) }))
  while (picked.length < limit && rest.length) {
    const scored = rest.map((r) => ({ ...r, s: r.adj - (artists.get((r.t.artist ?? '').toLowerCase()) ?? 0) * 1.5 - (recent.has(r.t.id) ? 2 : 0) - (avoid.has(r.t.id) ? 3 : 0) }))
    const top = Math.max(...scored.map((x) => x.s)); const band = scored.filter((x) => x.s >= top - Math.max(2, Math.abs(top) * 0.3))
    const weights = band.map((x) => 1 + Math.max(0, x.s - (top - 2)) * 0.2); const sum = weights.reduce((a, b) => a + b, 0)
    let r = rng() * sum; let pick = band[band.length - 1]; for (let i = 0; i < band.length; i++) { r -= weights[i]; if (r <= 0) { pick = band[i]; break } }
    picked.push(pick.t); rest = rest.filter((x) => x.t.id !== pick.t.id); const a = (pick.t.artist ?? '').toLowerCase(); artists.set(a, (artists.get(a) ?? 0) + 1)
  }
  // not enough "fresh" songs to fill the queue: top up with the held-back suitable ones, best first (still relevant, only repeated)
  if (picked.length < limit) {
    const have = new Set(picked.map((t) => t.id))
    for (const { t } of [...cands].sort((a, b) => b.rel + base(b.t) - (a.rel + base(a.t)))) { if (picked.length >= limit) break; if (have.has(t.id) || (t.id === o.currentId && cands.length > 1)) continue; picked.push(t); have.add(t.id) }
  }
  const pickedIds = new Set(picked.map((t) => t.id)); const nearbyList = nearby.filter((t) => !pickedIds.has(t.id)).slice(0, 8)
  const alternatives = picked.length >= need ? [] : [...pool].filter((t) => !pickedIds.has(t.id) && inLang(t)).sort((a, b) => (b.favourite ? 1 : 0) - (a.favourite ? 1 : 0) || b.playCount - a.playCount).slice(0, 8)
  void total; void now
  return { tracks: picked, matched: picked.length, mode: o.mode, language: o.language, shortfall: Math.max(0, need - picked.length), alternatives, nearby: nearbyList, estimated: true, relaxed,
    note: 'Mood is estimated from the song’s metadata (title, artist, album, genre, tags, tempo when known), your corrections and your listening history — Hobbay does not analyse the audio.' }
}

/** How alike two songs are, from the metadata they share. 0 = nothing in common. Used for "songs like this one". */
export function similarity(a: Track, b: Track): number {
  if (a.id === b.id) return 0
  let s = 0
  if (a.artist && b.artist && a.artist.toLowerCase() === b.artist.toLowerCase()) s += 3
  if (a.album && b.album && a.album.toLowerCase() === b.album.toLowerCase()) s += 2
  const la = trackLanguage(a), lb = trackLanguage(b); if (la && la === lb) s += 1.5
  if (a.genre && b.genre && a.genre.toLowerCase() === b.genre.toLowerCase()) s += 2
  if (a.tags?.length && b.tags?.some((t) => a.tags!.includes(t))) s += 2
  const ma = new Map(classifyMood(a).map((m) => [m.mode, m.score])); for (const m of classifyMood(b)) { const x = ma.get(m.mode); if (x) s += Math.min(x, m.score) * 0.6 }
  if (a.bpm && b.bpm) { const d = Math.abs(a.bpm - b.bpm); if (d <= 10) s += 2; else if (d >= 40) s -= 2 }
  return s
}
export function similarTracks(all: Track[], ref: Track, limit = 10, o: { exclude?: string[]; rng?: () => number } = {}): Track[] {
  const rng = o.rng ?? Math.random; const ex = new Set(o.exclude ?? [])
  return all.filter((t) => !ex.has(t.id)).map((t) => ({ t, s: similarity(ref, t) })).filter((x) => x.s > 0).map((x) => ({ ...x, s: x.s + rng() * 0.5 })).sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.t)
}
