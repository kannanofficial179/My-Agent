/**
 * Reply wording in English, Thanglish and Tamil. The assistant answers in the language the person used
 * (or the language chosen in Settings) and never claims something happened that did not.
 */
import { dateKey, addDays } from '@/pa/logic'
import type { Lang } from './nlp/thanglish'

export type RLang = 'en' | 'thanglish' | 'ta'
export type Style = 'friendly' | 'brief'

export function replyLang(user: Lang, setting: 'auto' | 'en' | 'thanglish' | 'ta', remembered?: Lang): RLang {
  if (setting !== 'auto') return setting
  const l = user === 'en' && remembered ? remembered : user
  return l
}

type Vars = Record<string, string | number | undefined>
const M = {
  reminderSet: { en: 'Done! I’ve set a reminder for {when}: {what}.', thanglish: 'Seri! {when} {what}-ku reminder set panniten.', ta: 'சரி! {when} {what} நினைவூட்டல் அமைத்துவிட்டேன்.' },
  reminderExists: { en: 'You already have that reminder ({when}).', thanglish: 'Indha reminder already irukku ({when}).', ta: 'இந்த நினைவூட்டல் ஏற்கனவே உள்ளது ({when}).' },
  askTime: { en: 'What exact time should I set the reminder for ({what})?', thanglish: 'Indha reminder-ku exact time sollunga. ({what})', ta: 'இந்த நினைவூட்டலுக்கு சரியான நேரம் சொல்லுங்கள். ({what})' },
  askTimeMorning: { en: 'What time is “morning” for you? Tell me a time, like 8 AM. (You can save it in Settings → Assistant.)', thanglish: 'Morning-na eppo? Time sollunga, like 8 AM. (Settings → Assistant-la save pannalam.)', ta: 'காலை என்றால் எத்தனை மணிக்கு? நேரம் சொல்லுங்கள், எ.கா. 8 AM.' },
  askTitle: { en: 'What should I remind you about?', thanglish: 'Enna-ku remind pannanum? Sollunga.', ta: 'எதற்காக நினைவூட்ட வேண்டும்?' },
  past: { en: 'That time has already passed, so I did not set it. Tell me another time.', thanglish: 'Andha time already poiduchu, so set pannala. Vera time sollunga.', ta: 'அந்த நேரம் முடிந்துவிட்டது. வேறு நேரம் சொல்லுங்கள்.' },
  topicNoted: { en: 'Got it — {when} {what}. Want me to remind you? Tell me the time.', thanglish: 'Seri — {when} {what}. Remind pannanuma? Time sollunga.', ta: 'சரி — {when} {what}. நினைவூட்ட வேண்டுமா? நேரம் சொல்லுங்கள்.' },
  themeSet: { en: '{theme} mode automation is on — it switches every day at {time}.', thanglish: 'Seri! {theme} mode automation set panniten — daily {time}-ku maarum.', ta: 'சரி! தினமும் {time} மணிக்கு {theme} மோட் தானாக மாறும்.' },
  themeExists: { en: '{theme} mode automation is already active ({time}).', thanglish: '{theme} mode automation already active-ah irukku ({time}).', ta: '{theme} மோட் தானியக்கம் ஏற்கனவே இயங்குகிறது ({time}).' },
  themeChanged: { en: 'The {theme} mode automation now runs at {time}.', thanglish: '{theme} mode automation ippo {time}-ku run aagum.', ta: '{theme} மோட் இப்போது {time} மணிக்கு மாறும்.' },
  themeNow: { en: 'Switched to {theme} mode.', thanglish: 'Seri, {theme} mode-ku maathiten.', ta: 'சரி, {theme} மோடுக்கு மாற்றிவிட்டேன்.' },
  taskDone: { en: 'Nice! I marked “{task}” as completed.', thanglish: 'Super! “{task}” complete-nu mark panniten.', ta: 'அருமை! “{task}” முடிந்ததாகக் குறித்துவிட்டேன்.' },
  taskWhich: { en: 'Which task did you finish? Tell me its name.', thanglish: 'Edha task mudichuchu? Peyar sollunga.', ta: 'எந்த வேலை முடிந்தது? பெயர் சொல்லுங்கள்.' },
  nothingOn: { en: 'Nothing is planned for {when} — you’re free!', thanglish: '{when} onnum plan illa — free!', ta: '{when} எதுவும் திட்டமிடப்படவில்லை — சுதந்திரமாக இருக்கிறீர்கள்!' },
  whatsOn: { en: 'Here’s what you have {when}:', thanglish: '{when} unga plan itho:', ta: '{when} உங்கள் திட்டம்:' },
  askNote: { en: 'What should the note say?', thanglish: 'Enna note-nu sollunga.', ta: 'குறிப்பில் என்ன எழுத வேண்டும்?' },
  askTask: { en: 'What is the task?', thanglish: 'Enna task-nu sollunga.', ta: 'என்ன வேலை?' },
  noteSaved: { en: 'Saved your note.', thanglish: 'Note save aagiduchu.', ta: 'குறிப்பு சேமிக்கப்பட்டது.' },
  taskAdded: { en: 'Added the task “{task}”.', thanglish: '“{task}” task add panniten.', ta: '“{task}” பணி சேர்க்கப்பட்டது.' },
  remembered: { en: 'Memory updated. I’ll remember that: {fact}.', thanglish: 'Seri, nyabagam vechukiren: {fact}.', ta: 'சரி, நினைவில் வைத்துக்கொள்கிறேன்: {fact}.' },
  failed: { en: 'Sorry — {reason}', thanglish: 'Sorry — {reason}', ta: 'மன்னிக்கவும் — {reason}' },
  notUnderstood: { en: 'I didn’t quite get that. Could you say it another way?', thanglish: 'Puriyala, konjam vera maathiri sollunga.', ta: 'புரியவில்லை, வேறு விதமாக சொல்லுங்கள்.' },
  yesNo: { en: 'Yes', thanglish: 'Aama', ta: 'ஆம்' },
} as const
export type Key = keyof typeof M

export function T(l: RLang, style: Style, key: Key, v: Vars = {}): string {
  let s: string = M[key][l]
  for (const [k, val] of Object.entries(v)) s = s.split(`{${k}}`).join(String(val ?? ''))
  if (style === 'brief') s = s.replace(/^(Seri!|Done!|Super!|Nice!|சரி!|அருமை!)\s*/, '')
  return s
}

const PART = (h: number) => (h < 12 ? 'morning' : h < 16 ? 'afternoon' : h < 20 ? 'evening' : 'night')
const TA_PART: Record<string, string> = { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை', night: 'இரவு' }
/** "Naalaikku morning 8:00 AM" / "tomorrow morning at 8:00 AM". `at` and `now` must be in the same (zoned) frame. */
export function whenPhrase(l: RLang, at: Date, now: Date): string {
  const k = dateKey(at), t = dateKey(now)
  const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  const part = PART(at.getHours())
  const abs = at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  if (l === 'en') return `${k === t ? 'today' : k === addDays(t, 1) ? 'tomorrow' : abs} ${part} at ${time}`
  if (l === 'ta') return `${k === t ? 'இன்று' : k === addDays(t, 1) ? 'நாளை' : abs} ${TA_PART[part]} ${time}`
  return `${k === t ? 'Innaikku' : k === addDays(t, 1) ? 'Naalaikku' : abs} ${part} ${time}`
}
export function dayWord(l: RLang, key: string, now: Date): string {
  const t = dateKey(now)
  if (l === 'en') return key === t ? 'today' : key === addDays(t, 1) ? 'tomorrow' : key
  if (l === 'ta') return key === t ? 'இன்று' : key === addDays(t, 1) ? 'நாளை' : key
  return key === t ? 'Innaikku' : key === addDays(t, 1) ? 'Naalaikku' : key
}
export const themeWord = (l: RLang, th: 'dark' | 'light') => (l === 'ta' ? (th === 'dark' ? 'இருள்' : 'ஒளி') : th === 'dark' ? 'Dark' : 'Light')
