/**
 * Natural-language date/time understanding in the device's local time zone.
 * Rule: never invent what the user did not say. A missing or ambiguous part is reported
 * (`missing`) so the assistant can ask, instead of guessing.
 */
import { addDays, dateKey, parseKey } from '@/pa/logic'

export type PartOfDay = 'morning' | 'afternoon' | 'evening' | 'night'
export interface ParsedWhen {
  date?: string                 // YYYY-MM-DD
  time?: string                 // HH:MM (24h)
  offsetMs?: number             // "in 30 minutes"
  partOfDay?: PartOfDay         // said "evening" without an exact time
  ambiguousHour?: number        // said "at 6" with no am/pm
  consumed: string[]            // phrases recognised (so callers can strip them from titles)
}
export type Missing = 'time' | 'ampm' | 'date' | null
export interface ResolvedWhen { at?: Date; missing: Missing; parsed: ParsedWhen }

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const pad = (n: number) => String(n).padStart(2, '0')
const hhmm = (h: number, m: number) => `${pad(h)}:${pad(m)}`

export function parseWhen(input: string, now: Date): ParsedWhen {
  let s = ` ${input.toLowerCase().replace(/[,.]/g, (c) => (c === ',' ? ' ' : c === '.' ? '' : c))} `
  const out: ParsedWhen = { consumed: [] }
  const take = (re: RegExp): RegExpExecArray | null => { const m = re.exec(s); if (m) { out.consumed.push(m[0].trim()); s = s.replace(m[0], ' ') } return m }
  const today = dateKey(now)

  // relative offsets: "in 30 minutes", "in an hour", "in half an hour"
  let m = take(/\bin (half an|an|a|\d+(?:\.\d+)?) ?(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/)
  if (m) {
    const q = m[1] === 'half an' ? 0.5 : m[1] === 'an' || m[1] === 'a' ? 1 : Number(m[1])
    const unit = m[2][0] === 'm' ? 60000 : m[2][0] === 'h' ? 3600000 : m[2][0] === 'd' ? 86400000 : 7 * 86400000
    out.offsetMs = Math.round(q * unit)
    return out
  }

  // dates
  if (take(/\bday after tomorrow\b/)) out.date = addDays(today, 2)
  else if (take(/\btomorrow\b/)) out.date = addDays(today, 1)
  else if (take(/\btonight\b/)) { out.date = today; out.partOfDay = 'night' }
  else if (take(/\btoday\b/)) out.date = today
  else if ((m = take(/\b(?:(next|this|on) )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) {
    const want = WEEKDAYS.indexOf(m[2]); const have = now.getDay()
    let diff = (want - have + 7) % 7
    if (diff === 0 || m[1] === 'next' && diff < 7 - 0 && false) diff = 7
    if (m[1] === 'next' && diff <= 0) diff += 7
    out.date = addDays(today, diff)
  } else if ((m = take(/\b(?:on )?(\d{4})-(\d{2})-(\d{2})\b/))) out.date = `${m[1]}-${m[2]}-${m[3]}`
  else if ((m = take(new RegExp(`\\b(?:on )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTHS.join('|')})\\b`)))) out.date = monthDay(now, MONTHS.indexOf(m[2]), Number(m[1]))
  else if ((m = take(new RegExp(`\\b(?:on )?(${MONTHS.join('|')}) (\\d{1,2})(?:st|nd|rd|th)?\\b`)))) out.date = monthDay(now, MONTHS.indexOf(m[1]), Number(m[2]))

  // part of day (only when there is no exact time)
  if (take(/\b(?:in the )?morning\b/)) out.partOfDay = 'morning'
  else if (take(/\b(?:in the )?afternoon\b/)) out.partOfDay = 'afternoon'
  else if (take(/\b(?:in the )?evening\b/)) out.partOfDay = 'evening'
  else if (take(/\bat night\b/)) out.partOfDay = 'night'

  // exact times
  if (take(/\bnoon\b/)) { out.time = '12:00'; out.partOfDay = undefined }
  else if (take(/\bmidnight\b/)) { out.time = '00:00'; out.partOfDay = undefined }
  else if ((m = take(/\b(?:at |@ )?(\d{1,2})(?::(\d{2}))? ?(a\.?m\.?|p\.?m\.?|am|pm)\b/))) {
    let h = Number(m[1]); const min = Number(m[2] ?? 0); const pm = m[3].startsWith('p')
    if (h >= 1 && h <= 12 && min < 60) { if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; out.time = hhmm(h, min); out.partOfDay = undefined }
  } else if ((m = take(/\b(?:at |@ )(\d{1,2}):(\d{2})\b/))) {
    const h = Number(m[1]), min = Number(m[2])
    if (h <= 23 && min < 60) { out.time = hhmm(h, min); out.partOfDay = undefined }
  } else if ((m = take(/\b(?:at |@ )(\d{1,2})(?: ?o'?clock)?\b/))) {
    const h = Number(m[1])
    if (h >= 13 && h <= 23) { out.time = hhmm(h, 0); out.partOfDay = undefined }
    else if (h >= 1 && h <= 12) {
      // "at 6" is ambiguous — unless the user also said morning/afternoon/evening/night
      if (out.partOfDay === 'morning') out.time = hhmm(h === 12 ? 0 : h, 0)
      else if (out.partOfDay === 'afternoon' || out.partOfDay === 'evening' || out.partOfDay === 'night') out.time = hhmm(h < 12 ? h + 12 : h, 0)
      else out.ambiguousHour = h
      if (out.time) out.partOfDay = undefined
    }
  }
  return out
}

function monthDay(now: Date, month: number, day: number): string {
  let y = now.getFullYear()
  if (new Date(y, month, day, 23, 59).getTime() < now.getTime()) y++
  return `${y}-${pad(month + 1)}-${pad(day)}`
}

/** Turn what was said into a concrete moment — or say exactly what is missing. */
export function resolveWhen(parsed: ParsedWhen, now: Date, opts: { requireDate?: boolean } = {}): ResolvedWhen {
  if (parsed.offsetMs !== undefined) return { at: new Date(now.getTime() + parsed.offsetMs), missing: null, parsed }
  const hasTimeInfo = parsed.time !== undefined
  if (parsed.ambiguousHour !== undefined) return { missing: 'ampm', parsed }
  if (!hasTimeInfo && (parsed.partOfDay || parsed.date)) return { missing: 'time', parsed }
  if (!hasTimeInfo) return { missing: opts.requireDate ? 'date' : 'time', parsed }
  let date = parsed.date
  if (!date) {
    // a bare time means "the next time it is that time"
    const [h, m] = parsed.time!.split(':').map(Number)
    const t = new Date(now); t.setHours(h, m, 0, 0)
    date = dateKey(t.getTime() > now.getTime() ? now : parseKey(addDays(dateKey(now), 1)))
  }
  const [h, m] = parsed.time!.split(':').map(Number)
  const at = parseKey(date); at.setHours(h, m, 0, 0)
  return { at, missing: null, parsed }
}

/** Combine a previously understood date with a newly supplied time (follow-up answers like "10 AM"). */
export function mergeWhen(prev: ParsedWhen | undefined, next: ParsedWhen): ParsedWhen {
  if (!prev) return next
  return {
    date: next.date ?? prev.date, time: next.time ?? prev.time, offsetMs: next.offsetMs ?? prev.offsetMs,
    partOfDay: next.time ? undefined : next.partOfDay ?? prev.partOfDay, ambiguousHour: next.time ? undefined : next.ambiguousHour ?? prev.ambiguousHour,
    consumed: [...prev.consumed, ...next.consumed],
  }
}

/** A bare answer to "what time?" — accepts "10 AM", "6 pm", "18:30", "noon", "at 7", "in the evening at 7". */
export function parseTimeAnswer(text: string, now: Date, hint?: PartOfDay): ParsedWhen {
  const w = parseWhen(/\b(am|pm|a\.m|p\.m|noon|midnight|:|o'?clock)/i.test(text) || /\bat\b/i.test(text) ? text : `at ${text.trim()}`, now)
  if (w.ambiguousHour !== undefined && hint && hint !== 'morning') { w.time = hhmm(w.ambiguousHour < 12 ? w.ambiguousHour + 12 : w.ambiguousHour, 0); w.ambiguousHour = undefined }
  if (w.ambiguousHour !== undefined && hint === 'morning' && w.ambiguousHour >= 4 && w.ambiguousHour <= 11) { w.time = hhmm(w.ambiguousHour, 0); w.ambiguousHour = undefined }
  return w
}

export const fmtWhen = (d: Date, now: Date) => {
  const k = dateKey(d), t = dateKey(now)
  const day = k === t ? 'today' : k === addDays(t, 1) ? 'tomorrow' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })
  return `${day} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}`
}
