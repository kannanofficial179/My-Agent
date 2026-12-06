/**
 * Thanglish (Tamil written in English letters), Tamil script and mixed Tamil-English understanding.
 *
 * Spelling in Thanglish is free-form ("naalaikku", "nalaiku", "nalaikku"), so every word is compared in a
 * "collapsed" form (lower-case, repeated letters merged). Nothing here guesses: a request is only returned when
 * its meaning was actually found, and a missing time or title is reported so the assistant can ask.
 */
import { parseWhen, type ParsedWhen } from './dates'

export type Lang = 'en' | 'ta' | 'thanglish'

// ------------------------------------------------------------------ Tamil script → Latin
const VOWEL: Record<string, string> = { 'அ': 'a', 'ஆ': 'aa', 'இ': 'i', 'ஈ': 'ee', 'உ': 'u', 'ஊ': 'oo', 'எ': 'e', 'ஏ': 'e', 'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'o', 'ஔ': 'au' }
const SIGN: Record<string, string> = { 'ா': 'aa', 'ி': 'i', 'ீ': 'ee', 'ு': 'u', 'ூ': 'oo', 'ெ': 'e', 'ே': 'e', 'ை': 'ai', 'ொ': 'o', 'ோ': 'o', 'ௌ': 'au' }
const CONS: Record<string, string> = { 'க': 'k', 'ங': 'ng', 'ச': 'ch', 'ஞ': 'nj', 'ட': 't', 'ண': 'n', 'த': 'th', 'ந': 'n', 'ப': 'p', 'ம': 'm', 'ய': 'y', 'ர': 'r', 'ல': 'l', 'வ': 'v', 'ழ': 'zh', 'ள': 'l', 'ற': 'r', 'ன': 'n', 'ஜ': 'j', 'ஷ': 'sh', 'ஸ': 's', 'ஹ': 'h' }
const PULLI = '்'
export const hasTamil = (s: string) => /[஀-௿]/.test(s)

export function tamilToLatin(s: string): string {
  let out = ''
  const cs = [...s]
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i]
    if (CONS[c] !== undefined) {
      const n = cs[i + 1]
      if (n === PULLI) { out += CONS[c]; i++ } else if (n && SIGN[n] !== undefined) { out += CONS[c] + SIGN[n]; i++ } else out += CONS[c] + 'a'
    } else if (VOWEL[c] !== undefined) out += VOWEL[c]
    else out += c
  }
  return out
}

// ------------------------------------------------------------------ tokens
export const collapse = (s: string) => s.toLowerCase().replace(/[^a-z0-9:]/g, '').replace(/([a-z])\1+/g, '$1')
export interface Tok { raw: string; key: string }
/** Splits into words, treating "automatic-ah", "QMS-ku" as the word plus a separate suffix. */
export function tokenize(text: string): Tok[] {
  const words = text.replace(/[“”"()]/g, ' ').split(/\s+/).filter(Boolean)
  const out: Tok[] = []
  for (const w0 of words) {
    const w = w0.replace(/^[,.;:!?]+|[,.;:!?]+$/g, '')
    if (!w) continue
    const parts = /^\d{1,2}:\d{2}$/.test(w) ? [w] : w.split(/[-–/]/).filter(Boolean)
    for (const p of parts) out.push({ raw: p, key: collapse(p) })
  }
  return out
}

// ------------------------------------------------------------------ vocabulary (keys are collapsed)
const set = (...k: string[]) => new Set(k)
const TOMORROW = set('nalaiku', 'nalai', 'nalaiyku', 'tomorrow', 'tomorow', 'nalaikku')
const TODAY = set('inaiku', 'iniki', 'inaiki', 'indru', 'indhaiku', 'indraiku', 'inru', 'inraiku', 'today', 'inaikku', 'indhanaal')
const YESTERDAY = set('nethu', 'netru', 'nethaiku', 'yesterday')
const NOW_ = set('ipo', 'ipodhu', 'ipotu', 'ipa', 'ippo', 'now')
const PART: Record<string, 'morning' | 'afternoon' | 'evening' | 'night'> = {
  kalaila: 'morning', kalai: 'morning', kalaiyil: 'morning', morning: 'morning', moring: 'morning', mrng: 'morning',
  madhiyam: 'afternoon', madiyam: 'afternoon', mathiyam: 'afternoon', madhyanam: 'afternoon', madhiyanam: 'afternoon', afternon: 'afternoon', afternoon: 'afternoon',
  sayangalam: 'evening', sayankalam: 'evening', sayngalam: 'evening', malai: 'evening', evening: 'evening', evning: 'evening',
  rathri: 'night', rathiri: 'night', ravu: 'night', iravu: 'night', irava: 'night', night: 'night', nite: 'night',
}
const ENG_WHEN = /^(tonight|noon|midnight|am|pm|at|on|in|next|this|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(:\d{2})?(am|pm)?)$/
const MINUTE = /^(nimidam|nimisham|nimida|nimi|min|mins|minute|minutes|nimidathula)/
const HOUR = /^(manineram|maninera|hour|hours|hr|hrs|manineramla)/
const isRemind = (k: string) => /^(remind|reminder|alert)$/.test(k) || /^(ny|gn|gy)a[bp]ag/.test(k) || /^ninaiv(u|o)?(p|t)/.test(k) || /^ninaivootu/.test(k)
const isRememberWord = (k: string) => /^(ny|gn|gy)a[bp]agam$/.test(k)
const isGo = (k: string) => /^(pogan|pogav|pogum|poganu|pogon)/.test(k) || k === 'ponum' || k === 'ponumnu'
const isDo = (k: string) => /^(panan|panav|seyan|seiyan|seyav|seiyav|seyyav|panum)/.test(k)
const isFinish = (k: string) => /^mudikan|^mudikav/.test(k)
const isBuy = (k: string) => /^(vangan|vangav)/.test(k)
const isSee = (k: string) => /^(pakan|parkan|pakav|parkav)/.test(k)
const isSend = (k: string) => /^(anupan|anupav)/.test(k)
const isDone = (k: string) => /^mud(ich|inj)/.test(k) && !isFinish(k)
const isObligation = (k: string) => isGo(k) || isDo(k) || isFinish(k) || isBuy(k) || isSee(k) || isSend(k)
const FILLER = set('enaku', 'enakku', 'naan', 'nan', 'na', 'ku', 'ah', 'a', 'la', 'il', 'nu', 'num', 'than', 'dha', 'da', 'di', 'sir', 'please', 'plz', 'pls', 'um', 'pannu', 'panu', 'panunga', 'panidu', 'pani', 'podu', 'seri', 'sari', 'inum', 'indha', 'intha', 'idha', 'itha', 'ithu', 'idhu', 'oru', 'to', 'the', 'my', 'me', 'and', 'mattrum', 'matrum', 'aprm', 'apram', 'apuram', 'mani', 'maniku', 'kul', 'kulla', 'sollu', 'solunga', 'konjam', 'ellam', 'ellaam')
const NUMW: Record<string, number> = { oru: 1, onnu: 1, rendu: 2, moonu: 3, naalu: 4, anju: 5, aaru: 6, ezhu: 7, ettu: 8, onbadhu: 9, pathu: 10, ara: 0.5 }

// ------------------------------------------------------------------ language detection
/** Words that are clearly Thanglish and would never appear in plain English. */
const STRONG = (k: string) => TOMORROW.has(k) && k !== 'tomorrow' && k !== 'tomorow' || TODAY.has(k) && !['today'].includes(k) || YESTERDAY.has(k) && k !== 'yesterday'
  || ['kalaila', 'kalai', 'kalaiyil', 'madhiyam', 'madiyam', 'mathiyam', 'sayangalam', 'rathri', 'rathiri', 'iravu', 'ipo', 'ipodhu', 'ipotu', 'inum', 'maniku', 'manineram', 'seri', 'sari', 'venam', 'vendam', 'iruku', 'enaku', 'solu', 'solunga', 'paru', 'mathu', 'matru', 'aku', 'aganum', 'mudinjiduchu', 'mudinjuduchu'].includes(k)
  || isRemind(k) && !/^(remind|reminder|alert)$/.test(k) || isObligation(k) || isDone(k) || /^pan(u|unga|idu|ni|ungal)$/.test(k) || k === 'podu' || k === 'patu'

export function detectLang(text: string): Lang {
  if (hasTamil(text)) return 'ta'
  const toks = tokenize(text)
  return toks.some((t) => STRONG(t.key)) ? 'thanglish' : 'en'
}

// ------------------------------------------------------------------ small answers
export function yesNoWord(text: string): 'yes' | 'no' | null {
  const t = tokenize(text).map((x) => x.key); if (!t.length || t.length > 3) return null
  if (t.every((k) => ['ama', 'amam', 'seri', 'sari', 'ok', 'okay', 'sure', 'yes', 'ya', 'yep', 'panu', 'panunga', 'podu', 'podunga', 'sey', 'seyu', 'dha', 'da', 'ah'].includes(k))) return 'yes'
  if (t.some((k) => ['ila', 'ilai', 'venam', 'vendam', 'no', 'cancel'].includes(k)) && t.length <= 3) return 'no'
  return null
}

// ------------------------------------------------------------------ date / time words → English phrase
/** Converts Thanglish date and time words in `text` to an English phrase that parseWhen understands. */
export function whenWords(text: string): { phrase: string; used: Set<number> } {
  const toks = tokenize(text); const used = new Set<number>(); const out: string[] = []
  for (let i = 0; i < toks.length; i++) {
    const k = toks[i].key; const next = toks[i + 1]?.key
    if (TOMORROW.has(k)) { if (k === 'nalai' && next && /^maru/.test(next)) { out.push('day after tomorrow'); used.add(i); used.add(i + 1); i++; continue } out.push('tomorrow'); used.add(i); continue }
    if (TODAY.has(k)) { out.push('today'); used.add(i); continue }
    if (YESTERDAY.has(k)) { out.push('yesterday'); used.add(i); continue }
    if (PART[k]) { out.push(PART[k] === 'night' ? 'at night' : `in the ${PART[k]}`); used.add(i); continue }
    if (NOW_.has(k)) { out.push('in 1 minute'); used.add(i); continue }
    // "innum 30 minutes la", "innum oru manineram la", "innum ara manineram"
    if (k === 'inum' || k === 'inumm') {
      const q = toks[i + 1]; const unit = toks[i + 2]
      const num = q ? (/^\d+(\.\d+)?$/.test(q.raw) ? Number(q.raw) : NUMW[q.key]) : undefined
      if (num !== undefined && unit && (MINUTE.test(unit.key) || HOUR.test(unit.key))) {
        out.push(`in ${num} ${MINUTE.test(unit.key) ? 'minutes' : 'hours'}`); [i, i + 1, i + 2].forEach((x) => used.add(x)); i += 2
        if (toks[i + 1] && /^(la|il|kul|kulla|ku|ula)$/.test(toks[i + 1].key)) { used.add(i + 1); i++ }
        continue
      }
    }
    // "8 manikku" → "at 8"
    if (/^\d{1,2}(:\d{2})?$/.test(k) && next && /^mani(ku|kul)?$/.test(next)) { out.push(`at ${toks[i].raw}`); used.add(i); used.add(i + 1); i++; continue }
    if (ENG_WHEN.test(k) && !/^(in|on|at|this|next)$/.test(k) || /^(in|on|at|this|next)$/.test(k) && toks[i + 1] && (ENG_WHEN.test(toks[i + 1].key) || /^\d/.test(toks[i + 1].key))) {
      // English fragments ("tomorrow", "9 am", "monday") pass straight through. A bare number is only a time when am/pm or "at" is with it.
      if (/^\d{1,2}$/.test(k) && !(next && /^(am|pm)$/.test(next)) && !(toks[i - 1] && toks[i - 1].key === 'at')) continue
      out.push(toks[i].raw.toLowerCase()); used.add(i)
    }
  }
  return { phrase: out.join(' '), used }
}

// ------------------------------------------------------------------ activities ("QMS dept poganum" → "Visit QMS department")
const EXPAND: Record<string, string> = { dept: 'department', depts: 'departments', mgr: 'manager', mtg: 'meeting', govt: 'government', doc: 'document', docs: 'documents', pls: '', plz: '' }
const CAPS = set('qms', 'hr', 'it', 'qa', 'api', 'ui', 'ux', 'sql', 'pc', 'ceo', 'cto', 'kpi', 'erp', 'sap', 'pdf', 'cv', 'atm', 'bsnl', 'tnpsc', 'ncc', 'qc', 'ppt')
const word = (t: Tok) => { const lo = t.raw.toLowerCase(); if (EXPAND[lo] !== undefined) return EXPAND[lo]; if (CAPS.has(lo)) return lo.toUpperCase(); return t.raw }
const cap = (s: string) => s.replace(/^\s*./, (c) => c.toUpperCase())

function itemFor(verb: 'go' | 'do' | 'finish' | 'buy' | 'see' | 'send', words: Tok[]): string | null {
  const ws = words.map(word).filter(Boolean)
  if (!ws.length) return null
  const lowered = words.map((w) => w.key)
  const callIx = lowered.indexOf('call')
  if (callIx >= 0) { const rest = ws.filter((_, i) => i !== callIx); return cap(`Call ${rest.join(' ')}`.trim()) }
  const body = ws.join(' ')
  switch (verb) {
    case 'go': return cap(`Visit ${body}`)
    case 'finish': return cap(`Finish ${body}`)
    case 'buy': return cap(`Buy ${body}`)
    case 'see': return cap(`See ${body}`)
    case 'send': return cap(`Send ${body}`)
    default: return cap(body)
  }
}

export interface ThParse {
  lang: Lang
  intent: 'theme_auto' | 'theme_now' | 'reminder' | 'statement' | 'done' | 'save_note' | 'whats_on' | 'task_add' | 'remember' | 'forget' | 'recall' | 'music' | 'none'
  items: string[]
  when: ParsedWhen
  hasWhen: boolean
  themes?: { theme: 'dark' | 'light'; time?: string }[]
  query?: string
  english?: string          // an English command for the existing pipeline (music etc.)
  fact?: string
}

const CLAUSE = /[.;!?\n]+|,|\s&\s|\s(?:mattrum|matrum|and)\s/i
const toHHMM = (when: ParsedWhen) => when.time

/** Understands one Thanglish / Tamil / mixed message. Returns null when it is plain English (or not understood). */
export function parseThanglish(textIn: string, now: Date): ThParse | null {
  const raw = hasTamil(textIn) ? tamilToLatin(textIn) : textIn
  const lang = detectLang(textIn)
  // memory commands work in every language (they are explicit: "remember that …", "forget …")
  const toks0 = tokenize(raw)
  if (/^(remember|note down) that\b/i.test(textIn.trim()) || /^forget\b/i.test(textIn.trim())) {
    const k0 = toks0.map((t) => t.key)
    if (/^forget\b/i.test(textIn.trim())) return { lang, intent: 'forget', items: [], when: { consumed: [] }, hasWhen: false, query: toks0.filter((t) => !/^(forget|the|about|my|that)$/i.test(t.raw) && !FILLER.has(t.key)).map((t) => t.raw).join(' ') }
    void k0
    return { lang, intent: 'remember', items: [], when: { consumed: [] }, hasWhen: false, fact: textIn.trim().replace(/^(remember|note down) that\s+/i, '') }
  }
  if (lang === 'en') return null
  const toks = tokenize(raw); const keys = toks.map((t) => t.key)
  if (!toks.length) return null
  const base: ThParse = { lang, intent: 'none', items: [], when: { consumed: [] }, hasWhen: false }
  const { phrase, used } = whenWords(raw)
  const when = phrase ? parseWhen(phrase, now) : { consumed: [] as string[] }
  const hasWhen = !!(when.date || when.time || when.partOfDay || when.offsetMs !== undefined || when.ambiguousHour !== undefined)
  const has = (re: RegExp) => keys.some((k) => re.test(k))
  const remind = keys.some(isRemind)

  // ---- memory commands
  if (/^(remember|note down) that\b/i.test(textIn.trim())) return { ...base, lang, intent: 'remember', fact: textIn.trim().replace(/^(remember|note down) that\s+/i, '') }
  if (keys.some(isRememberWord) && keys.some((k) => /^(ve|va)(ch|k)?(i)?(ch)?uko|^vechuko|^vachuko|^vechiko/.test(k))) {
    return { ...base, lang, intent: 'remember', fact: toks.filter((t) => !isRememberWord(t.key) && !/^(ve|va)(ch|k)/.test(t.key) && !FILLER.has(t.key)).map((t) => t.raw).join(' ') }
  }
  if (/^forget\b/i.test(textIn.trim()) || keys.some((k) => /^(maranth|marandh|marakka)/.test(k))) return { ...base, lang, intent: 'forget', query: toks.filter((t) => !/^(forget|maranth|marandh|marakka)/.test(t.key) && !FILLER.has(t.key)).map((t) => t.raw).join(' ') }


  // ---- theme: "Night aana automatic-ah dark mode ku maathu"
  const dark = keys.some((k) => /^dark/.test(k)); const light = keys.some((k) => /^(light|bright)/.test(k))
  if ((dark || light) && keys.some((k) => /^(mode|theme)$/.test(k))) {
    const conditional = keys.some((k) => /^(ana|anal|aanal|bodhu|pothu|time|neram)$/.test(k)) || has(/^(automatic|auto|thanaga|thanagave|daily|dhinam|dinam|dhinamum|dinamum|everyday|every|schedule)/)
    const parts = toks.map((t, i) => ({ i, p: PART[t.key] })).filter((x) => x.p)
    const dayparts = parts.map((x) => x.p!)
    if (conditional || dayparts.length) {
      const themeSeq = toks.filter((t) => /^dark/.test(t.key) || /^(light|bright)/.test(t.key)).map((t) => (/^dark/.test(t.key) ? 'dark' : 'light') as 'dark' | 'light')
      const themes: ThParse['themes'] = []
      for (const th of [...new Set(themeSeq)]) themes.push({ theme: th, time: toHHMM(when) && themeSeq.length === 1 ? toHHMM(when) : undefined })
      return { ...base, lang, intent: 'theme_auto', when, hasWhen, themes }
    }
    return { ...base, lang, intent: 'theme_now', themes: [{ theme: dark && !light ? 'dark' : 'light' }] }
  }

  // ---- finished a task: "intha task mudichiten"
  if (keys.some(isDone)) {
    const q = toks.filter((t, i) => !isDone(t.key) && !FILLER.has(t.key) && !used.has(i) && !/^(task|work|vela|velai)$/.test(t.key)).map((t) => word(t)).join(' ').trim()
    return { ...base, lang, intent: 'done', query: q || undefined }
  }

  // ---- "what do I have today?"
  if (keys.includes('ena') && has(/^(work|vela|velai|irukku|iruku|plan|task|tasks|schedule|reminder|reminders|event|events|meeting)$/) && !keys.some(isObligation)) {
    return { ...base, lang, intent: 'whats_on', when: hasWhen ? when : parseWhen('today', now), hasWhen: true }
  }

  // ---- music
  if (has(/^(patu|song|songs|music|padal)$/)) {
    if (has(/^(next|adutha|aduthu)$/)) return { ...base, lang, intent: 'music', english: 'next song' }
    if (has(/^(stop|nirutu|nirutha|pause)$/)) return { ...base, lang, intent: 'music', english: 'pause music' }
    if (has(/^(podu|podunga|play|pannu|panu|vei|vai|ketka|kekanum)/)) return { ...base, lang, intent: 'music', english: 'play my music' }
  }

  // ---- clauses → activities
  const items: string[] = []
  const clauses = raw.split(CLAUSE).map((c) => c.trim()).filter(Boolean)
  for (const c of clauses) {
    const ct = tokenize(c); const idx = ct.findIndex((t) => isObligation(t.key))
    if (idx < 0) continue
    const v = ct[idx].key; const verb = isGo(v) ? 'go' : isFinish(v) ? 'finish' : isBuy(v) ? 'buy' : isSee(v) ? 'see' : isSend(v) ? 'send' : 'do'
    const cw = whenWords(c).used
    const words = ct.slice(0, idx).filter((t, i) => !cw.has(i) && !FILLER.has(t.key) && !isRemind(t.key) && !isObligation(t.key))
    const it = itemFor(verb, words); if (it) items.push(it)
  }
  // "QMS dept & bug fix remind pannu" — no obligation verb: the leftover words are what to be reminded about
  if (!items.length && remind) {
    for (const c of clauses) {
      const ct = tokenize(c); const cw = whenWords(c).used
      const words = ct.filter((t, i) => !cw.has(i) && !FILLER.has(t.key) && !isRemind(t.key) && !ENG_WHEN.test(t.key) && !PART[t.key])
      if (words.length) items.push(cap(words.map(word).join(' ')))
    }
  }
  const uniq = [...new Set(items.filter(Boolean))]

  if (remind) return { ...base, lang, intent: 'reminder', items: uniq, when, hasWhen }
  if (uniq.length) return { ...base, lang, intent: 'statement', items: uniq, when, hasWhen }

  // ---- note / task creation ("indha note save pannu", "milk task add pannu")
  if (has(/^note$/) && has(/^(save|podu|pannu|panu|ezhuthu|ezhudhu|add)$/)) {
    const body = toks.filter((t) => !/^(note|save|podu|pannu|panu|ezhuthu|ezhudhu|add)$/.test(t.key) && !FILLER.has(t.key)).map((t) => t.raw).join(' ')
    return { ...base, lang, intent: 'save_note', query: body || undefined }
  }
  if (has(/^task$/) && has(/^(add|podu|serku|serkanum|pannu|panu)$/)) {
    const body = toks.filter((t) => !/^(task|add|podu|serku|serkanum|pannu|panu)$/.test(t.key) && !FILLER.has(t.key)).map((t) => t.raw).join(' ')
    return { ...base, lang, intent: 'task_add', query: body || undefined, when, hasWhen }
  }
  return { ...base, lang, intent: 'none', when, hasWhen }
}

/** For answers to a pending question ("morning 8 manikku", "aama"): the same text as plain English. */
export function answerAsEnglish(text: string): string {
  const raw = hasTamil(text) ? tamilToLatin(text) : text
  const yn = yesNoWord(raw); if (yn) return yn
  if (detectLang(raw) === 'en') return text
  const { phrase } = whenWords(raw)
  return phrase || text
}
