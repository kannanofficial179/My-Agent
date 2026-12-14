/**
 * One reading of recurring requests, whatever the wording (English, Tamil words, Thanglish):
 * "Daily 6 AM dark theme", "Kaalaila 6 manikku dark mode activate pannu" → the same structure.
 * Time rules: an explicit AM/PM wins; morning is never PM; evening and night are never AM (except after midnight);
 * a bare "6" is asked about, never guessed.
 */
export type SchedAction = { kind: 'theme'; theme: 'dark' | 'light' } | { kind: 'summary' } | { kind: 'reminder'; title: string }
export type Part = 'morning' | 'afternoon' | 'evening' | 'night'
export interface Slot { time?: string; ambiguousHour?: number; part?: Part; days: number[]; actions: SchedAction[] }
export type Parsed = { slots: Slot[] } | { unsupported: string }

const PARTS: [Part, RegExp][] = [['morning', /\b(morning|kaalai\w*|kalai\w*)\b/], ['afternoon', /\b(afternoon|madhiyam|mathiyam|madiyam)\b/], ['evening', /\b(evening|maalai\w*|malai|sayangalam|saayangalam)\b/], ['night', /\b(night|raa?thiri|raa?thri|iravu)\b/]]
const REPEAT = /\b(every ?day|every|daily|each|automatic\w*|auto|dhinam\w*|dinam\w*|thinam\w*|dhinasari|schedule pann\w*)\b/
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const clean = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\b([ap])\.m\.?/g, '$1m').replace(/[!?]+|\.$/g, '').replace(/-(ah|a)\b/g, '').replace(/\s+/g, ' ').trim()
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`

/** The time of day in a phrase. `hour` is 24-hour once the meridiem or part of day is known. */
export function readClock(text: string, part?: Part): { time?: string; ambiguousHour?: number } {
  const t = clean(text)
  const p = part ?? PARTS.find(([, re]) => re.test(t))?.[0]
  const m = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/.exec(t) ?? /\b(\d{1,2})(?:[:.](\d{2}))?(?!\s*(?:min|nimi|hour|hr|sec|st\b|nd\b|rd\b|th\b))\b/.exec(t)
  if (!m) return /\bnoon\b/.test(t) ? { time: '12:00' } : /\bmidnight\b/.test(t) ? { time: '00:00' } : {}
  let h = Number(m[1]); const min = Number(m[2] ?? 0); const mer = m[3]
  if (h > 23 || min > 59) return {}
  if (mer) { if (h > 12 || h === 0) return {}; return { time: hhmm((h % 12) + (mer === 'pm' ? 12 : 0), min) } }
  if (h > 12 || h === 0 || (m[2] !== undefined && m[1].startsWith('0'))) return { time: hhmm(h, min) }
  if (p === 'morning') return { time: hhmm(h % 12, min) }
  if (p === 'afternoon' || p === 'evening') return { time: hhmm((h % 12) + 12, min) }
  if (p === 'night') return { time: hhmm(h === 12 ? 0 : h < 5 ? h : h + 12, min) }
  return { ambiguousHour: h, ...(min ? { time: undefined } : {}) }
}

export function readActions(text: string): SchedAction[] {
  const t = clean(text); const out: SchedAction[] = []
  // the reminder keeps its whole list ("wake up, drink water and exercise") unless another command starts
  const rem = /\bremind me (?:about|to|of) (.+?)(?=$|(?:,| and)(?: and)? (?:show|switch|turn|set|tell|give|read|list|change|dark|light)\b)/.exec(t)
  const rest = rem ? t.replace(rem[0], ' ') : t
  if (/\b(mode|theme)\b/.test(rest)) for (const th of new Set([...rest.matchAll(/\b(dark|light)\b/g)].map((x) => x[1] as 'dark' | 'light'))) out.push({ kind: 'theme', theme: th })
  if (/\b(tasks?|work list|to-?do|agenda|my day|daily summary|schedule list)\b/.test(rest) && /\b(show|kaatu|kaattu|kaanbi|list|summary|summari[sz]e|tell|read|display|sollu|give)\b/.test(rest)) out.push({ kind: 'summary' })
  if (rem) out.push({ kind: 'reminder', title: rem[1].replace(/\b(every|daily|at \d.*)\b.*$/, '').trim() || rem[1] })
  return out
}

function readDays(t: string): number[] {
  if (/\bweekdays?\b/.test(t)) return [1, 2, 3, 4, 5]
  if (/\bweekends?\b/.test(t)) return [0, 6]
  return DAYS.map((d, i) => (new RegExp(`\\b${d}s?\\b`).test(t) ? i : -1)).filter((i) => i >= 0)
}

/** null when the message is not a recurring request about something that can be scheduled here. */
export function parseSchedule(textIn: string): Parsed | null {
  const t = clean(textIn)
  const themeAtTime = /\b(dark|light)\b.*\b(mode|theme)\b/.test(t) && PARTS.some(([, re]) => re.test(t)) && /\b\d{1,2}\b/.test(t)
  if (!REPEAT.test(t) && !themeAtTime) return null
  if (/\b(cancel|delete|remove|venam|vendam|disable)\b/.test(t)) return null
  const actions = readActions(t)
  // monthly schedules are read by the workflow language (nl.ts)
  if (/\b(every|each) month\b|\bmonthly\b|\bof every month\b/.test(t)) return null
  // "every morning at 6 … and every evening at 6 …" is two schedules
  const parts = t.split(/\s*(?:,|\band\b)\s*(?=(?:every|daily|each)\b)/)
  const slots: Slot[] = parts.map((s) => {
    const part = PARTS.find(([, re]) => re.test(s))?.[0]
    return { ...readClock(s, part), part, days: readDays(s), actions: readActions(s) }
  })
  // actions written once apply to every time that names none
  if (slots.some((s) => !s.actions.length)) { if (!actions.length) return null; for (const s of slots) if (!s.actions.length) s.actions = actions }
  return { slots }
}
