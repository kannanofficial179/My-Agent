/** Dates, amounts and names found in a sentence, and small wording helpers. Pure. */
import type { Content } from './types'

export interface Sent { text: string; ref: string; section?: string; heading: boolean; i: number }
/** A file as sentences, in order, each knowing where it came from. */
export function sentencesOf(c: Content): Sent[] {
  const out: Sent[] = []
  for (const b of c.blocks) {
    const parts = b.kind === 'para' ? b.text.split(/(?<=[.!?।])(?<!\b(?:Rs|Mr|Mrs|Ms|Dr|No|St|vs|e\.g|i\.e|etc|approx|Inc|Ltd|Co)\.)(?<!\b[A-Z]\.)\s+(?=[\p{Lu}\p{Lo}\d“"(₹$€£])/u) : [b.text]
    for (const p of parts) { const text = p.trim(); if (/[\p{L}\p{N}]/u.test(text)) out.push({ text, ref: b.ref, section: b.section, heading: b.kind === 'heading', i: out.length }) }
  }
  return out
}

// ---------------------------------------------------------------- dates
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MON = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?'
const DATE = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MON},? (\\d{4})\\b|\\b${MON} (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})\\b|\\b(\\d{4})-(\\d{2})-(\\d{2})\\b|\\b(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4})\\b|\\b${MON} (\\d{4})\\b`, 'gi')
export interface Found { raw: string; at: number }
export interface DateFound extends Found { /** YYYY-MM-DD, or YYYY-MM when no day was given. */ iso: string }
export function datesIn(text: string): DateFound[] {
  const out: DateFound[] = []; const two = (n: number) => String(n).padStart(2, '0')
  for (const m of text.matchAll(DATE)) {
    const mon = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1
    let y = 0, mo = 0, d = 0
    if (m[1]) [d, mo, y] = [+m[1], mon(m[2]), +m[3]]
    else if (m[4]) [mo, d, y] = [mon(m[4]), +m[5], +m[6]]
    else if (m[7]) [y, mo, d] = [+m[7], +m[8], +m[9]]
    else if (m[10]) { [d, mo, y] = [+m[10], +m[11], +m[12]]; if (mo > 12) [d, mo] = [mo, d] }                          // day first, unless that is impossible
    else if (m[13]) { [mo, y] = [mon(m[13]), +m[14]]; out.push({ raw: m[0], at: m.index, iso: `${y}-${two(mo)}` }); continue }
    if (mo < 1 || mo > 12 || d < 1 || d > new Date(y, mo, 0).getDate()) continue
    out.push({ raw: m[0], at: m.index, iso: `${y}-${two(mo)}-${two(d)}` })
  }
  return out
}
export const longDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d || 1).toLocaleDateString('en-GB', d ? { day: 'numeric', month: 'long', year: 'numeric' } : { month: 'long', year: 'numeric' }) }
const day = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d || 1) / 86400_000 }
export const daysBetween = (a: string, b: string) => Math.round(day(b) - day(a))
export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
export function fromToday(iso: string, now = new Date()): string {
  const n = daysBetween(today(now), iso); if (iso.length < 10) return ''
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `${n} days from today` : n === -1 ? 'yesterday' : `${-n} days ago`
}

// ---------------------------------------------------------------- amounts and other numbers
const CUR: Record<string, string> = { '₹': '₹', rs: '₹', inr: '₹', rupees: '₹', $: '$', usd: '$', dollars: '$', '€': '€', eur: '€', euros: '€', '£': '£', gbp: '£', pounds: '£' }
const SCALE: Record<string, number> = { lakh: 1e5, lakhs: 1e5, crore: 1e7, crores: 1e7, million: 1e6, billion: 1e9, thousand: 1e3 }
const AMOUNT = /(₹|\bRs\.?|\bINR|\$|\bUSD|€|\bEUR|£|\bGBP)\s?(\d[\d,]*(?:\.\d+)?)(?:\s?(lakhs?|crores?|million|billion|thousand)\b)?|\b(\d[\d,]*(?:\.\d+)?)(?:\s(lakhs?|crores?|million|billion|thousand))?\s?(rupees|INR|USD|dollars|EUR|euros|GBP|pounds)\b/gi
export interface Amount extends Found { value: number; cur: string }
export function amountsIn(text: string): Amount[] {
  return [...text.matchAll(AMOUNT)].map((m) => ({ raw: m[0], at: m.index, value: +(m[2] ?? m[4]).replace(/,/g, '') * (SCALE[(m[3] ?? m[5] ?? '').toLowerCase()] ?? 1), cur: CUR[(m[1] ?? m[6]).toLowerCase().replace('.', '')] ?? '' })).filter((a) => Number.isFinite(a.value))
}
/** Every other number: counts, percentages, versions. Dates and amounts are cut out first. */
export function numbersIn(text: string): Found[] {
  let t = text; for (const x of [...datesIn(text), ...amountsIn(text)]) t = t.slice(0, x.at) + ' '.repeat(x.raw.length) + t.slice(x.at + x.raw.length)
  return [...t.matchAll(/(?<![\w.])\d[\d,]*(?:\.\d+)?\s?%?/g)].map((m) => ({ raw: m[0].trim().replace(/,$/, ''), at: m.index }))
}
export const money = (n: number, cur = '') => `${n < 0 ? '−' : ''}${cur}${Math.abs(Math.round(n * 100) / 100).toLocaleString(cur === '₹' ? 'en-IN' : 'en-US', { maximumFractionDigits: 2 })}`

// ---------------------------------------------------------------- people
const NAME = "(?:(?:Mr|Ms|Mrs|Dr)\\.? )?[A-Z][\\w'’-]+(?: (?:[A-Z]\\.|[A-Z][\\w'’-]+)){0,3}"
const TEAM = "[Tt]he (?:[\\w&-]+ ){1,4}(?:team|department|group|office|committee|vendor|contractor)"
const RESPONSIBLE: RegExp[] = [
  new RegExp(`\\b(?:[Rr]esponsible(?: (?:person|party|owner|officer))?|[Oo]wner|[Aa]ssigned to|[Aa]ssignee|[Pp]roject [Ll]ead|[Tt]eam [Ll]ead|[Ll]ead|[Mm]anager|[Ii]n[- ]charge|[Pp]repared by)\\s*(?::|\\||–|-)\\s*(${NAME}|${TEAM})`),
  new RegExp(`(${NAME}|${TEAM})(?:,[^,.]{2,60},| \\([^)]{2,60}\\))? (?:is|are|will be|remains?) (?:fully |also |directly |jointly )?(?:responsible|accountable|in charge)`),
  new RegExp(`(?:[Rr]esponsibility|[Rr]esponsible|assigned|owned|led|managed|handled|delivered|completed|overseen|coordinated) (?:for this |for it )?(?:by|to|lies with|rests with|is with) (${NAME}|${TEAM})`),
  new RegExp(`(${NAME}|${TEAM})(?:,[^,.]{2,60},| \\([^)]{2,60}\\))? (?:will|must|shall|is to|has to) (?:complete|deliver|finish|submit|lead|handle|prepare|own|oversee|manage|sign)`),
]
const NOT_NAME = /^(?:The|This|That|These|It|We|They|All|Each|Phase|Section|Report|Project|Delivery|Final|Deadline|Budget|Total|If|No|Any|Work|Testing|Payment)\b(?! (?:[\w&-]+ )*(?:team|department|group|office|committee|vendor|contractor))/
export function responsibleIn(text: string): string | null {
  for (const re of RESPONSIBLE) { const n = re.exec(text)?.[1]?.replace(/['’]s$/, '').trim(); if (n && !NOT_NAME.test(n)) return n.replace(/^[Tt]he /, 'the ') }
  return null
}

// ---------------------------------------------------------------- words
const STOP = new Set('a an the is are was were be been being do does did have has had will would shall should can could may might must of in on at to for from by with about as into than then that this these those it its they them their he she his her we our you your i me my and or but not no if so what which who whom when where why how many much there here any some all give tell show find please mentioned mention mentions document file pdf report sheet spreadsheet page paper explain say says said according inside also just more most'.split(' '))
export const stem = (w: string) => { const x = w.toLowerCase(); return x.length > 4 ? x.replace(/(?:ies)$/, 'y').replace(/(?:ments?|ations?|ing|ed|es|s|ly)$/, '').replace(/([^aeiou])\1$/, '$1') || x : x.replace(/s$/, '') }
export const words = (t: string): string[] => t.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
export const keywords = (t: string) => [...new Set(words(t).filter((w) => !STOP.has(w) && w.length > 1).map(stem))]
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const shorten = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, '')}…`)
export const listed = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)

const EASY: [RegExp, string][] = [
  [/\bno later than\b/gi, 'by'], [/\bon or before\b/gi, 'by'], [/\bprior to\b/gi, 'before'], [/\bsubsequent to\b/gi, 'after'], [/\bin the event (?:that|of)\b/gi, 'if there is'], [/\bcommenc(e|es|ed)\b/gi, 'start$1'], [/\bstarte(s|d)?\b/gi, 'start$1'],
  [/\butili[sz](e|es|ed)\b/gi, 'us$1'], [/\bfacilitate\b/gi, 'help'], [/\bterminate\b/gi, 'end'], [/\bapproximately\b/gi, 'about'], [/\bin order to\b/gi, 'to'], [/\bwith respect to\b|\bwith regard to\b/gi, 'about'], [/\bshall\b/gi, 'must'], [/\bsubmission\b/gi, 'handing in'],
  [/\bin accordance with\b|\bpursuant to\b/gi, 'following'], [/\badditional\b/gi, 'more'], [/\bpersonnel\b/gi, 'staff'], [/\bprocure(ment)?\b/gi, 'buying'], [/\bremuneration\b/gi, 'pay'], [/\bexpenditure\b/gi, 'spending'], [/\bstakeholders\b/gi, 'the people involved'], [/\bfinali[sz]ed\b/gi, 'finished'], [/\bobtain\b/gi, 'get'], [/\bnotwithstanding\b/gi, 'despite'],
]
export const easier = (s: string) => EASY.reduce((t, [re, to]) => t.replace(re, to), s)
