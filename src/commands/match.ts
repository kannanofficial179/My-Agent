/**
 * Turning what was said into a configured command. Pure and synchronous.
 * A trigger phrase is matched at the START of the sentence, so “Start Browser and create a note about shopping”
 * is a trigger ("Start Browser") plus a task — never the whole sentence taken as one phrase.
 */
import type { CommandDef } from './catalog'

export interface Override { primary?: string; alts: string[]; enabled: boolean; modifiedAt?: number }
export type Config = Record<string, Override>

/** lower-case, no punctuation, single spaces. Keeps every script (Tamil included). */
export function normalize(s: string): string {
  return String(s ?? '').normalize('NFKC').toLowerCase().replace(/[’‘`´]/g, "'").replace(/[^\p{L}\p{N}\p{M}'\s]/gu, ' ').replace(/\s+/g, ' ').trim()
}
const FILLER = new Set(['hey', 'hi', 'ok', 'okay', 'bobo', 'please', 'pls', 'plz', 'um', 'uh', 'umm', 'hmm', 'now', 'can', 'you', 'could', 'would', 'kindly', 'sollu', 'pannu', 'da', 'ji'])

function lev(a: string, b: string): number {
  if (a === b) return 0
  const m = a.length, n = b.length
  if (!m || !n) return Math.max(m, n)
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[n]
}
/** Same word, allowing for a typo or a voice-transcription slip in longer words. */
export const closeWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && lev(a, b) <= 1) || (Math.min(a.length, b.length) >= 9 && lev(a, b) <= 2)

export interface Hit { def: CommandDef; phrase: string; custom: boolean; words: number; exact: boolean; rest: string }

/** The phrases that fire a command: its custom primary and alternatives, or (for commands handled here by default) its default. */
export function phrasesOf(def: CommandDef, cfg: Config): { phrase: string; custom: boolean }[] {
  const o = cfg[def.id]
  const out: { phrase: string; custom: boolean }[] = []
  if (o?.primary) out.push({ phrase: o.primary, custom: true })
  else if (def.engineDefault && def.default) out.push({ phrase: def.default, custom: false })
  for (const a of o?.alts ?? []) out.push({ phrase: a, custom: true })
  return out.filter((p) => normalize(p.phrase))
}

const LEAD = /^(?:(?:and then|and|then|to|for|about|that|called|named|saying|says|as)\b[\s,:-]*|[:,.\-–—]+\s*)+/i

/** Words of the original text paired with their normalised form (empty ones dropped), so the rest keeps its casing. */
function words(text: string) {
  return text.trim().split(/\s+/).map((raw) => ({ raw, n: normalize(raw) })).filter((w) => w.n)
    .flatMap((w) => (w.n.includes(' ') ? w.n.split(' ').map((n) => ({ raw: w.raw, n })) : [w]))
}

export function matchPhrase(text: string, phrase: string): { words: number; exact: boolean; rest: string } | null {
  const ws = words(text)
  const want = normalize(phrase).split(' ')
  let start = 0
  while (start < ws.length && FILLER.has(ws[start].n) && !want.includes(ws[start].n)) start++
  if (ws.length - start < want.length) return null
  let exact = true
  for (let i = 0; i < want.length; i++) {
    const w = ws[start + i].n
    if (w === want[i]) continue
    if (!closeWord(w, want[i])) return null
    exact = false
  }
  // the raw words after the phrase; text between raw tokens keeps its own spacing
  const consumed = ws.slice(0, start + want.length)
  let pos = 0, last = ''
  const t = text.trim()
  for (const w of consumed) { if (w.raw === last) continue; last = w.raw; const at = t.indexOf(w.raw, pos); if (at < 0) break; pos = at + w.raw.length }
  let rest = t.slice(pos).replace(/^[\s,.:;!?\-–—]+/, '')
  rest = rest.replace(LEAD, '').trim()
  return { words: want.length, exact, rest }
}

export type Resolution =
  | { kind: 'none' }
  | { kind: 'hit'; hit: Hit; others: Hit[] }
  | { kind: 'conflict'; hits: Hit[] }

/** Every command whose configured phrase opens the sentence; the best one wins, and a real tie is reported, never guessed. */
export function resolve(text: string, defs: CommandDef[], cfg: Config): Resolution {
  const hits: Hit[] = []
  for (const def of defs) {
    for (const p of phrasesOf(def, cfg)) {
      const m = matchPhrase(text, p.phrase)
      if (m) hits.push({ def, phrase: p.phrase, custom: p.custom, words: m.words, exact: m.exact, rest: m.rest })
    }
  }
  if (!hits.length) return { kind: 'none' }
  const score = (h: Hit) => h.words * 10 + (h.exact ? 5 : 0) + (h.custom ? 1 : 0)
  hits.sort((a, b) => score(b) - score(a))
  const top = hits[0]
  const tied = hits.filter((h) => score(h) === score(top) && h.def.id !== top.def.id)
  // custom beats default when both match equally well; two customs (or two defaults) that tie must be asked about
  const sameKind = tied.filter((h) => h.custom === top.custom)
  if (sameKind.length) {
    const seen = new Set<string>(), uniq: Hit[] = []
    for (const h of [top, ...sameKind]) if (!seen.has(h.def.id)) { seen.add(h.def.id); uniq.push(h) }
    return { kind: 'conflict', hits: uniq }
  }
  return { kind: 'hit', hit: top, others: hits.filter((h) => h !== top) }
}

/** Where a phrase would collide with another command's phrase (custom or default), and where it merely overlaps. */
export function findConflicts(phrase: string, defs: CommandDef[], cfg: Config, exceptId?: string) {
  const n = normalize(phrase)
  const same: { def: CommandDef; phrase: string; custom: boolean; kind: 'primary' | 'alt' | 'default' }[] = []
  const overlap: { def: CommandDef; phrase: string }[] = []
  for (const def of defs) {
    if (def.id === exceptId) continue
    const o = cfg[def.id]
    const all: { phrase: string; custom: boolean; kind: 'primary' | 'alt' | 'default' }[] = []
    if (o?.primary) all.push({ phrase: o.primary, custom: true, kind: 'primary' })
    if (def.default && !o?.primary) all.push({ phrase: def.default, custom: false, kind: 'default' })
    for (const a of o?.alts ?? []) all.push({ phrase: a, custom: true, kind: 'alt' })
    for (const p of all) {
      const pn = normalize(p.phrase)
      if (pn === n) same.push({ def, ...p })
      else if (pn.startsWith(n + ' ') || n.startsWith(pn + ' ')) overlap.push({ def, phrase: p.phrase })
    }
  }
  return { same, overlap }
}
