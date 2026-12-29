import type { Track } from '@/db/types'

/**
 * Mood understanding for the personal DJ.
 * Honest by design: a track's mood is ESTIMATED from the mood words in the SONG's own name, its genre / tags / tempo, and your corrections.
 * Movie, album, actor, composer and playlist names are never evidence: a love song from an action film is not a Mass song.
 * Only files on this device are measured, for tempo and loudness (rhythm.ts); a streamed song's sound can't be read. Tracks with no matching word are never claimed to match.
 */
export type Mode = 'feelgood' | 'mass' | 'melody' | 'romantic' | 'sad' | 'relax' | 'sleep' | 'workout' | 'focus' | 'party' | 'kuthu' | 'folk' | 'motivation' | 'travel' | 'devotional' | 'nostalgia' | 'instrumental' | 'surprise'
export type Energy = 'high' | 'mid' | 'low'

interface ModeDef { label: string; energy: Energy; words: RegExp; /** any of these rules the song out for this mood */ avoid?: RegExp; /** modes whose words count as "close", never as a match */ near?: Mode[]; /** a song with one of these moods can't also be this one */ conflicts?: Mode[] }
const GENTLE = /\b(melody|melodious|romantic|romance|love|kadhal|kaadhal|sad|soga|sogam|soft|lullaby|sleep|calm|relax\w*|unplugged|acoustic|sentiment|devotional)\b/i
const SOFT_MODES: Mode[] = ['melody', 'romantic', 'sad', 'relax', 'sleep', 'devotional']
const LOUD_MODES: Mode[] = ['mass', 'kuthu', 'party', 'workout']
export const MODES: Record<Mode, ModeDef> = {
  feelgood: { label: 'Feel-Good', energy: 'mid', words: /\b(happy|feel ?good|good ?vibes?|smile|joy|sunshine|cheer|fun|uplift\w*|best days?|walking on|santhosham)\b/i, avoid: /\b(sad|cry|tears|alone|lonely|goodbye|pain|broken|sorry)\b/i, near: ['melody', 'party'] },
  mass: { label: 'Mass', energy: 'high', words: /\b(mass|massu|theri|vera level|rowdy|thug|gethu|kuthu|entry|(hero )?intro(duction)? song|anthem|adrenaline)\b/i, avoid: GENTLE, near: ['workout', 'party'], conflicts: SOFT_MODES },
  melody: { label: 'Melody', energy: 'low', words: /\b(melody|melodies|melodious|melodic|unplugged|acoustic|soft|gentle)\b/i, avoid: /\b(mass|dj|remix|kuthu|rowdy)\b/i, near: ['romantic', 'nostalgia'], conflicts: LOUD_MODES },
  romantic: { label: 'Romantic', energy: 'low', words: /\b(love|kadhal|kaadhal|romantic|romance|ishq|pyaar|heart|kiss|kanmani|anbe|uyire|nenjame|valentine)\b/i, avoid: /\b(mass|kuthu|rowdy)\b/i, near: ['melody'], conflicts: LOUD_MODES },
  sad: { label: 'Sad', energy: 'low', words: /\b(sad|sorry|tears?|pain|broken|kanneer|vali|separation|goodbye|alone|lonely|miss(ing)? you|cry|heartbreak|breakup|soga|sogam|without you|love failure|emotional|dard|bewafa|judaai|pirivu|tholvi|azhugai)\b/i, avoid: /\b(party|dance|mass|happy|kuthu)\b/i, near: ['melody'], conflicts: LOUD_MODES },
  relax: { label: 'Relax', energy: 'low', words: /\b(relax(ing|ed)?|calm|chill|peaceful|soothing|lofi|lo-fi|ambient|soft|piano|acoustic|slow|rain|nature|meditation|serene|gentle|unwind)\b/i, avoid: /\b(mass|dj|remix|party|kuthu|rowdy|fire)\b/i, near: ['sleep', 'instrumental'], conflicts: LOUD_MODES },
  sleep: { label: 'Sleep', energy: 'low', words: /\b(sleep|sleeping|lullaby|thaalattu|thalattu|bedtime|ambient|calm|white noise|delta)\b/i, avoid: /\b(mass|dj|remix|party|kuthu|rowdy|fire|dance)\b/i, near: ['relax'], conflicts: LOUD_MODES },
  workout: { label: 'Workout', energy: 'high', words: /\b(workout|gym|pump|running|power|energy|energetic|training|cardio|warrior|champion|eye of the tiger|stronger|thunder)\b/i, avoid: GENTLE, near: ['mass', 'party'], conflicts: SOFT_MODES },
  focus: { label: 'Focus', energy: 'low', words: /\b(focus|study|concentrat(e|ion)|lofi|lo-fi|deep work|instrumental|ambient|piano|coding|reading)\b/i, avoid: /\b(party|dj|remix|mass|kuthu)\b/i, near: ['instrumental', 'relax'], conflicts: LOUD_MODES },
  party: { label: 'Party', energy: 'high', words: /\b(party|dance|club|dj|remix|kuthu|dhol|disco|edm|groove|dancefloor|night out|bhangra)\b/i, avoid: /\b(lullaby|sleep|sad|calm|devotional)\b/i, near: ['mass', 'feelgood'], conflicts: ['sad', 'sleep', 'relax', 'devotional'] },
  kuthu: { label: 'Kuthu', energy: 'high', words: /\b(kuthu|gaana|dappankuthu|dappaankuthu|tappanguchi)\b/i, avoid: GENTLE, near: ['mass', 'party', 'folk'], conflicts: SOFT_MODES },
  folk: { label: 'Folk', energy: 'mid', words: /\b(folk|naattupura|nattupura|naatupura|village song|gramiya|grama)\b/i, near: ['kuthu'] },
  motivation: { label: 'Motivation', energy: 'high', words: /\b(motivat\w+|inspir\w+|never give up|rise up|winner|victory|champion|vetri|thannambikkai)\b/i, avoid: /\b(lullaby|sleep|sad)\b/i, near: ['workout'] },
  travel: { label: 'Travel', energy: 'mid', words: /\b(travel|road|journey|drive|driving|highway|ride|trip|payanam|adventure|wanderlust)\b/i, near: ['feelgood', 'melody'] },
  devotional: { label: 'Devotional', energy: 'low', words: /\b(devotional|bhakti|bakthi|god|amman|murugan|vinayagar|ganesh|ganapathi|shiva|siva|krishna|perumal|bhajan|slokam|shlokam|kandha sasti|kanda sashti|ayyappan|hanuman|lakshmi|durga|aarti|suprabhatam|mantra|chalisa|saibaba)\b/i },
  nostalgia: { label: 'Nostalgia', energy: 'mid', words: /\b(old|classic|golden|retro|evergreen|90s|80s|70s|60s|nostalgi\w*|vintage|throwback)\b/i, near: ['melody'] },
  instrumental: { label: 'Instrumental', energy: 'low', words: /\b(instrumental|bgm|karaoke|theme music|flute|violin|piano|veena|saxophone|orchestra)\b/i, near: ['focus', 'relax'] },
  surprise: { label: 'Surprise Me', energy: 'mid', words: /$^/ },
}
export const MODE_LIST = Object.keys(MODES) as Mode[]
export const modeLabel = (m: Mode) => MODES[m].label

// upload labels that are not part of a song's name
const UPLOAD = /\s*[-:]?\s*[([]?\b(official\s+)?((full\s+)?video\s+song|lyric(al)?\s+(video|song)|lyrics?\s+video|official\s+(music\s+)?(video|audio|lyric\w*)|full\s+(song|video)|audio\s+song|lyrical|video|audio|promo|teaser|4k|hd)\b[)\]]?/gi
/** The song's own name, read out of an upload title such as "Movie - Song Video | cast | composer". The movie / album is only what is actually stored. */
export function songInfo(t: Pick<Track, 'title' | 'album'>): { title: string; movie?: string } {
  const head = t.title.split(/\s*[|｜]\s*/)[0] || t.title
  const strip = (x: string) => x.replace(UPLOAD, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–:]+|[\s\-–:]+$/g, '')
  const [a, b] = head.split(/\s+[-–]\s+/)
  if (b && b.search(UPLOAD) >= 0 && strip(b)) return { title: strip(b), movie: t.album ?? strip(a) }
  return { title: strip(head) || t.title, movie: t.album }
}

const LANG: Record<string, RegExp> = {
  tamil: /[஀-௿]|\btamil\b|\b(anirudh|ilayaraja|illayaraja|yuvan|harris jayaraj|gv prakash|dhanush|thalapathy|vijay|ajith|rajini|kamal|vairamuthu|sivakarthikeyan|santhosh narayanan|imman|dhina)\b/i,
  english: /\b(english|ed sheeran|taylor swift|weeknd|coldplay|eminem|adele|bruno mars|justin bieber|imagine dragons|billie eilish|drake|rihanna|maroon 5|dua lipa|post malone)\b/i,
  hindi: /[ऀ-ॿ]|\bhindi\b|\b(arijit|bollywood|kishore kumar|lata|rafi|atif|neha kakkar|badshah)\b/i,
  telugu: /[ఀ-౿]|\btelugu\b|\b(devi sri prasad|dsp|allu arjun)\b/i,
  malayalam: /[ഀ-ൿ]|\bmalayalam\b/i,
}
export type Lang = keyof typeof LANG
export const LANGS = Object.keys(LANG) as Lang[]
const textOf = (t: Track) => `${t.title} ${t.artist ?? ''} ${t.album ?? ''} ${t.genre ?? ''} ${t.language ?? ''} ${(t.tags ?? []).join(' ')} ${(t.fileName ?? '').replace(/\.[a-z0-9]+$/i, '')}`.replace(/[_\-.]+/g, ' ')

export function trackLanguage(t: Track): Lang | null { const own = (t.language ?? '').toLowerCase() as Lang; if (LANGS.includes(own)) return own; const x = textOf(t)
  const script = LANGS.find((l) => l !== 'english' && new RegExp(LANG[l].source.split('|')[0]).test(x)); if (script) return script
  const named = LANGS.filter((l) => new RegExp(`\\b${l}\\b`, 'i').test(x)); if (named.length) return named.length === 1 ? named[0] : null
  const hinted = LANGS.filter((l) => LANG[l].test(x)); return hinted.length === 1 ? hinted[0] : null }

const words = (x: string) => x.replace(/[_\-.]+/g, ' ')
export type Confidence = 'confirmed' | 'high' | 'medium' | 'low'
export interface MoodFit { score: number; evidence: string[]; nearOnly?: number; confidence?: Confidence; why?: string }

/** Estimated fit (0 = no evidence) of one track for a mode. Your own correction always wins; tempo (BPM) is used only when the track has one. */
export function classifyTrack(t: Track, mode: Mode): MoodFit {
  const verdict = t.userMoods?.[mode]
  if (verdict === 'no') return { score: 0, evidence: ['you said no'] }
  const d = MODES[mode]
  const name = words(songInfo(t).title); const labels = words(`${t.genre ?? ''} ${(t.tags ?? []).join(' ')}`)
  const find = (x: string, re: RegExp) => (x.match(new RegExp(re.source, 'gi')) ?? []).map((w) => w.toLowerCase())
  const inName = find(name, d.words); const inLabels = find(labels, d.words)
  const ev = [...new Set([...inName, ...inLabels])]
  let score = inName.length * 3 + inLabels.length * 4
  const fast = !!t.bpm && d.energy === 'high' && t.bpm >= 115; const slow = !!t.bpm && d.energy === 'low' && t.bpm <= 95
  const wrongTempo = !!t.bpm && ((d.energy === 'high' && t.bpm <= 85) || (d.energy === 'low' && t.bpm >= 125))
  if (fast || slow) { score += 3; ev.push(`${t.bpm} bpm`) }
  if (verdict === 'yes') return { score: score + 12, evidence: [...ev, 'you said yes'], confidence: 'confirmed', why: 'you marked it' }
  const all = `${name} ${labels}`
  const clash = !!d.avoid?.test(all) || wrongTempo || !!d.conflicts?.some((c) => t.userMoods?.[c] === 'yes')
  if (clash) return { score: 0, evidence: [] }
  if (score <= 0) { const near = (d.near ?? []).reduce((n, m) => n + find(all, MODES[m].words).length, 0); return { score: 0, evidence: [], nearOnly: near } }
  const confidence: Confidence = inLabels.length ? 'high' : inName.length + (fast || slow ? 1 : 0) >= 2 ? 'medium' : 'low'
  const why = inLabels.length ? `tagged ${inLabels[0]}` : inName.length ? `name says “${inName[0]}”` : `${t.bpm} bpm`
  return { score, evidence: ev, confidence, why }
}
/** The modes a track plausibly belongs to (estimated), best first. */
export function classifyMood(t: Track): ({ mode: Mode } & MoodFit)[] {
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
  const pool = all.filter((t) => !bad.has(t.id) && !ex.has(t.id) && !t.blocked)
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
  const seen = new Set<string>(); cands = cands.filter(({ t }) => { const k = `${songInfo(t).title.toLowerCase()}|${(t.artist ?? '').toLowerCase()}`; if (seen.has(t.id) || seen.has(k)) return false; seen.add(t.id); seen.add(k); return true })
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
  const picked: Track[] = []; const artists = new Map<string, number>(); const albums = new Map<string, number>(); let rest = eligible.map((e) => ({ t: e.t, adj: e.rel + base(e.t) }))
  while (picked.length < limit && rest.length) {
    const scored = rest.map((r) => ({ ...r, s: r.adj - (artists.get((r.t.artist ?? '').toLowerCase()) ?? 0) * 1.5 - (recent.has(r.t.id) ? 4 : 0) - (albums.get((r.t.album ?? '').toLowerCase()) ?? 0) - (avoid.has(r.t.id) ? 3 : 0) }))
    const unheard = scored.filter((x) => !recent.has(x.t.id)); const from = unheard.length ? unheard : scored      // a just-played song never jumps the queue
    const top = Math.max(...from.map((x) => x.s)); const band = from.filter((x) => x.s >= top - Math.max(2, Math.abs(top) * 0.3))
    const weights = band.map((x) => 1 + Math.max(0, x.s - (top - 2)) * 0.2); const sum = weights.reduce((a, b) => a + b, 0)
    let r = rng() * sum; let pick = band[band.length - 1]; for (let i = 0; i < band.length; i++) { r -= weights[i]; if (r <= 0) { pick = band[i]; break } }
    picked.push(pick.t); rest = rest.filter((x) => x.t.id !== pick.t.id); const a = (pick.t.artist ?? '').toLowerCase(); artists.set(a, (artists.get(a) ?? 0) + 1)
    const al = (pick.t.album ?? '').toLowerCase(); if (al) albums.set(al, (albums.get(al) ?? 0) + 1)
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
    note: 'Mood is estimated from the song’s name, genre, tags, tempo when known and your corrections, not from listening to streamed songs.' }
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
