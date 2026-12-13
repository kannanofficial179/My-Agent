/**
 * Turns what the user saved about a person into communication suggestions. It only rephrases the user's own notes; it never
 * adds traits, never guesses what the person thinks or intends, and never labels them. Every suggestion is a possibility.
 */
import type { PersonProfile } from './types'

export interface GuidanceSection { title: string; items: string[] }
export const HEDGE = 'These are suggestions built only from what you saved about them. People vary and change, so treat them as things to try, and correct the profile when you learn something new.'

/** Wording that would turn guidance into pressure or control. Declined, not answered. */
const MANIPULATIVE = /\b(manipulat\w*|gaslight\w*|guilt[- ]?trip\w*|control (?:him|her|them|my)|make (?:him|her|them) (?:feel guilty|afraid|obey|do what)|force (?:him|her|them)|trick (?:him|her|them)|exploit|blackmail|emotionally pressure|pressure (?:him|her|them) into)\b/i
export const isManipulative = (text: string) => MANIPULATIVE.test(text)

const all = (p: PersonProfile) => [p.personality, ...p.communication, ...p.appreciates, ...p.dislikes, ...p.boundaries, ...p.qualities, ...p.patterns.map((x) => x.text)].filter(Boolean)

export function guidance(p: PersonProfile, topic: 'general' | 'difficult' | 'feedback' | 'ask' = 'general'): GuidanceSection[] {
  const text = all(p).join(' | ').toLowerCase()
  const out: GuidanceSection[] = []
  const style: string[] = []
  if (/\bdirect|blunt|straight/.test(text)) style.push('Say the main point clearly and early, without long lead-ins.')
  if (/\bindirect|subtle|hint/.test(text)) style.push('Give a little context first, and keep your tone gentle.')
  if (/\bquiet|shy|reserved|introvert|few words|slow to reply/.test(text)) style.push('Leave pauses and allow time for a reply before moving on.')
  if (/\btalkative|chatty|expressive/.test(text)) style.push('Make space to listen, and check that your key point was heard.')
  if (/\badvance notice|notice|surprise|plans? chang|last[- ]minute|heads[- ]?up/.test(text)) style.push('Give advance notice about plans and changes where you can.')
  if (/\bwritten|text|message|email|chat/.test(text) && /prefer|likes?|better/.test(text)) style.push('Check whether a written message first suits them better than a call.')
  if (/\bdetail|specific|data|facts?/.test(text)) style.push('Bring specifics and examples rather than general impressions.')
  if (/\bbig picture|overview|summary|brief/.test(text)) style.push('Lead with a short summary, and offer detail if they want it.')
  p.communication.forEach((c) => style.push(`You noted they prefer: ${c}.`))
  if (style.length) out.push({ title: 'Communication suggestions', items: [...new Set(style)] })

  const care: string[] = []
  if (/public(?:ly)?[^|]*(?:critic|embarrass|call(?:ed)? out|correct)|critic\w* in (?:front|public)/.test(text)) care.push('Raise sensitive feedback privately, not in front of others.')
  if (/\binterrupt/.test(text)) care.push('Let them finish before you respond.')
  if (/\bsarcas|teas|jok/.test(text) && /dislike|hates?|doesn.?t like|upset/.test(text)) care.push('Keep humour light, and check how it lands.')
  p.dislikes.forEach((d) => care.push(`You noted they dislike: ${d}. Consider avoiding it.`))
  if (care.length) out.push({ title: 'Things to be careful with', items: [...new Set(care)] })

  if (p.appreciates.length) out.push({ title: 'What they seem to appreciate', items: p.appreciates.map((a) => `${a}.`.replace(/\.\.$/, '.')) })
  if (p.boundaries.length) out.push({ title: 'Boundaries to respect', items: p.boundaries.map((b) => `${b}.`.replace(/\.\.$/, '.')) })

  if (topic === 'difficult' || topic === 'feedback') {
    const steps = [
      'Choose a calm, private moment, and say in advance what you’d like to talk about if that suits them.',
      'Start from what you want for both of you, then describe the specific situation and how it affected you, using “I” statements.',
      'Ask for their view and listen to it. You can’t know their reasons until they tell you.',
      'Agree on one small next step, and offer to pause and come back if it gets heated.',
    ]
    if (style.some((x) => /direct/i.test(x))) steps.splice(1, 0, 'Keep it short and concrete. They may prefer you get to the point.')
    out.push({ title: topic === 'feedback' ? 'Giving feedback' : 'A way to approach a difficult conversation', items: steps })
  }
  if (topic === 'ask') {
    out.push({ title: 'Making a request', items: ['Say what you need, by when, and why it matters.', 'Make it easy to say “not now”, and offer an alternative if they can’t.'] })
  }
  if (!out.length) out.push({ title: 'Not enough saved yet', items: ['There is nothing in this profile to base suggestions on. Add how they like to communicate, what they appreciate or dislike, and any boundaries, and I can be specific.'] })
  return out
}

/** The profile as plain lines, each kept in the user's words and labelled as theirs. */
export function summary(p: PersonProfile): string[] {
  const l: string[] = []
  l.push(`${p.name} · ${p.relationship}`)
  if (p.personality) l.push(`You describe them as: ${p.personality}`)
  if (p.communication.length) l.push(`Communication you noted: ${p.communication.join('; ')}`)
  if (p.appreciates.length) l.push(`They appreciate: ${p.appreciates.join('; ')}`)
  if (p.dislikes.length) l.push(`They dislike: ${p.dislikes.join('; ')}`)
  if (p.boundaries.length) l.push(`Boundaries: ${p.boundaries.join('; ')}`)
  if (p.interests.length) l.push(`Interests: ${p.interests.join('; ')}`)
  return l
}
export const asText = (secs: GuidanceSection[]) => secs.map((s) => `${s.title}\n${s.items.map((i) => `• ${i}`).join('\n')}`).join('\n\n')

/** Upcoming dates within `horizon` days (year ignored: birthdays repeat). */
export function upcomingDates(p: PersonProfile, today: string, horizon = 30): { label: string; date: string; inDays: number }[] {
  const t = new Date(`${today}T00:00:00`); const out: { label: string; date: string; inDays: number }[] = []
  for (const d of p.dates) {
    const [, m, day] = d.date.split('-').map(Number); if (!m || !day) continue
    let next = new Date(t.getFullYear(), m - 1, day); if (next < t) next = new Date(t.getFullYear() + 1, m - 1, day)
    const inDays = Math.round((next.getTime() - t.getTime()) / 86400000)
    if (inDays <= horizon) out.push({ label: d.label, date: d.date, inDays })
  }
  return out.sort((a, b) => a.inDays - b.inDays)
}
/** Whether it has been longer than the chosen check-in gap since the last note or update. */
export function checkInDue(p: PersonProfile, lastNoteAt: number | undefined, now = Date.now()): boolean {
  if (!p.checkInDays) return false
  return now - Math.max(lastNoteAt ?? 0, p.createdAt) > p.checkInDays * 86400000
}
