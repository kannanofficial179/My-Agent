/**
 * Requests that need what happened earlier (the last mail, the last import) or the real state of the app
 * (what is connected, which automations exist). Every change still goes through the validated action registry.
 */
import * as lib from '@/music/library'
import { PLUGINS } from '@/plugins/center/catalog'
import { status } from '@/plugins/center/manager'
import { loadZoho, isConnected } from '@/plugins/zoho'
import { loadContext, patchContext } from './context'
import { explainMail } from './mailText'
import { parsePlayName } from './nlp/playName'
import { useApp } from '@/store/app'
import type { WorkflowStep } from '@/db/types'
import { parseSchedule, readActions, readClock, type SchedAction, type Slot } from './schedule'
import { engine } from './workflow/engine'
import { themeSource } from './actions/automation'
import type { Reply } from './dialogue'

type Exec = (action: string, params: unknown, opts?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>
const reply = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, source: 'local', ok: true, ...extra })
const THANGLISH = /\b(thanglish|tanglish|tamil|pannu|panni|pannunga|sollu|sollunga|puriyala|enna|andha|antha|indha|intha|irukku|venum|podu|manikku|kaalaila|maathu|idha|adha)\b/

const EXPLAIN = /^(?:(?:please|can you) )?(?:(?:indha|intha|andha|antha|this|that|the) (?:mail|email|message) )?(?:(?:thanglish|tanglish|tamil)(?: la| le| il)? )?(?:explain|summari[sz]e|puriyala|vilakku)(?: (?:this|that|the|it)(?: mail| email| message)?)?(?: (?:in|la|le) (?:thanglish|tanglish|tamil))?(?: (?:pannu|panni sollu|pannunga))?$/
const SHORTER = /^(?:konjam )?(?:short(?:-?ah| ah|er)?|surukkama)(?: sollu(?:nga)?)?$|^make it shorter$/
const THANGLISH_ONLY = /^(?:(?:in )?(?:thanglish|tanglish)(?: la| le| il)?)(?: (?:sollu|sollunga|explain|explain pannu))?$/

/** "cancel dark mode automation" */
export function parseThemeCancel(text: string): ('dark' | 'light')[] | null {
  const t = text.toLowerCase()
  if (!/\b(dark|light)\b/.test(t) || !/\b(automation|schedule|daily|auto\w*)\b/.test(t) || !/\b(cancel|delete|remove|stop|disable|turn off|venam|vendam)\b/.test(t)) return null
  return [...new Set([...t.matchAll(/\b(dark|light)\b/g)].map((m) => m[1] as 'dark' | 'light'))]
}

const RECENT = 15 * 60_000
const label = (a: SchedAction) => (a.kind === 'theme' ? `Switch to ${a.theme} mode` : a.kind === 'summary' ? 'Show tasks, reminders and schedule' : `Remind you about ${a.title}`)
const stepFor = (a: SchedAction, i: number, time: string): WorkflowStep => ({
  id: `s${i + 1}`, dependsOn: [], label: label(a),            // independent steps: one failing does not stop the others
  ...(a.kind === 'theme' ? { action: 'changeTheme', params: { theme: a.theme } } : a.kind === 'summary' ? { action: 'showDailySummary', params: {} } : { action: 'createReminder', params: { title: a.title, at: `{{clock.today}}T${time}:00` } }),
})
const clock12 = (hm: string) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const daysText = (d: number[]) => (!d.length ? 'every day' : d.length === 5 ? 'on weekdays' : d.length === 2 ? 'on weekends' : `on ${d.map((x) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x]).join(', ')}`)

/** Saves what parseSchedule understood, only through the validated actions, and reports each part by what really happened. */
async function saveSchedule(text: string, slots: Slot[], th: boolean, source: 'chat' | 'voice', exec: Exec): Promise<Reply> {
  const tz = useApp.getState().settings.timezone; const s = useApp.getState().settings
  const unsure = slots.find((x) => !x.time && x.ambiguousHour !== undefined)
  if (unsure) {
    await patchContext({ pendingSchedule: { text, hour: unsure.ambiguousHour! } })
    const h = unsure.ambiguousHour!
    return reply(th ? `${h} AM-aa illa ${h} PM-aa?` : `${h} AM or ${h} PM?`, { chips: [`${h} AM`, `${h} PM`] })
  }
  const lines: string[] = []; let ok = true; const cards = []; const ids: string[] = []; let confirm: Reply | null = null
  for (const slot of slots) {
    const themeOnly = slot.actions.every((a) => a.kind === 'theme') && !slot.days.length
    // "every evening, dark mode" with no clock uses the time the user saved in Settings, and says which
    const saved = slot.part === 'morning' ? [s.morningModeTime, s.nightModeTime].find((x) => x < '12:00') : slot.part ? [s.nightModeTime, s.morningModeTime].find((x) => x >= '12:00') : undefined
    const pair = themeOnly && !slot.time && slot.actions.length > 1
    const time = slot.time ?? (pair ? s.nightModeTime : themeOnly ? saved : undefined)
    if (!time) { await patchContext({ pendingSchedule: { text, hour: 0 } }); return reply(th ? 'Ethana manikku? (like 6 AM)' : 'What time should it run? (for example 6 AM)') }
    if (themeOnly) {
      for (const a of slot.actions) {
        if (a.kind !== 'theme') continue
        const at = pair ? (a.theme === 'dark' ? s.nightModeTime : s.morningModeTime) : time
        const r = await exec('setThemeAutomation', { theme: a.theme, time: at }, { source })
        if (!r.ok) { ok = false; lines.push(r.text); continue }
        const w = (await engine.list()).find((q) => q.source === themeSource(a.theme)); if (w) ids.push(w.id)
        lines.push(r.text === 'already' ? (th ? `${a.theme} mode ${clock12(at)} automation already irukku. Duplicate create pannala.` : `Already set: ${a.theme} mode every day at ${clock12(at)}.`) : th ? `Seri! Daily ${clock12(at)}-ku ${a.theme} mode set panniten.` : `${r.text === 'changed' ? 'Updated' : 'Set'}: ${a.theme} mode every day at ${clock12(at)} (${tz}).`)
        cards.push(...(r.cards ?? []))
      }
      continue
    }
    const steps = slot.actions.map((a, i) => stepFor(a, i, time))
    const same = (await engine.list()).find((w) => w.trigger.type === 'schedule' && w.trigger.time === time && String(w.trigger.days) === String(slot.days) && JSON.stringify(w.steps.map((x) => [x.action, x.params])) === JSON.stringify(steps.map((x) => [x.action, x.params])))
    if (same) { ids.push(same.id); lines.push(th ? 'Indha automation already irukku. Duplicate create pannala.' : 'That automation already exists, so I didn’t create another.'); continue }
    confirm = await exec('createWorkflow', { name: `${clock12(time)} ${daysText(slot.days)}: ${slot.actions.map(label).join(', ')}`.slice(0, 80), description: text.slice(0, 280), trigger: { type: 'schedule', time, days: slot.days, tz }, steps, enabled: true }, { source })
    break
  }
  if (ids.length) await patchContext({ lastSchedule: { ids, at: Date.now() } })
  if (/tomorrow'?s? (schedule|tasks|plan)/i.test(text)) { ok = false; lines.push('Not added: preparing tomorrow’s schedule can’t be automated yet.') }
  if (confirm) return lines.length ? { ...confirm, text: `${lines.join('\n')}\n\n${confirm.text}` } : confirm
  return reply(`${lines.join('\n')}\n${th ? 'App open-la irukkum bodhu mattum run aagum.' : 'It runs while the app is open.'}`, { ok, cards, source: 'app' })
}

/** "change it to 7", "make it 6 PM instead", "also light mode", "cancel that": about the schedule made just now. */
async function editSchedule(t: string, ids: string[], th: boolean): Promise<Reply | null> {
  const list = (await engine.list()).filter((w) => ids.includes(w.id) && w.trigger.type === 'schedule')
  if (!list.length) return null
  if (/^(?:cancel|delete|remove) (?:that|it|this)$|^(?:idha|adha) (?:cancel|delete) pannu$/.test(t)) {
    for (const w of list) await engine.remove(w.id)
    await patchContext({ lastSchedule: undefined })
    return reply(th ? 'Andha automation cancel panniten.' : `Cancelled: ${list.map((w) => w.name).join('; ')}.`)
  }
  const change = /^(?:(?:change|move|update|make) (?:it|that) (?:to |at )?|adha )(\d{1,2}(?:[:.]\d{2})?(?: ?[ap]m)?(?: (?:in the )?(?:morning|evening|night))?)(?: instead| ku maathu| maathu)?$/.exec(t)
  const also = /^(?:and )?(?:also|plus|kooda)\b|\b(?:um|also) (?:add )?pannu$|\balso$/.test(t) ? readActions(t.includes('mode') || t.includes('theme') ? t : `${t} mode`) : []
  if (!change && !also.length) return null
  if (list.length > 1) return reply(th ? 'Rendu automation irukku. Edha maathanum? Workflows page-la paarunga.' : 'I just made more than one schedule. Which one? You can edit it on the Workflows page.', { ok: false })
  const w = list[0]; if (w.trigger.type !== 'schedule') return null
  if (change) {
    let { time } = readClock(change[1])
    if (!time) { const c = readClock(change[1]); const pm = Number(w.trigger.time.slice(0, 2)) >= 12; time = c.ambiguousHour !== undefined ? readClock(`${change[1]} ${pm ? 'pm' : 'am'}`).time : undefined }   // "to 7" keeps AM / PM
    if (!time) return reply('I didn’t catch the new time. Try “change it to 7 AM”.', { ok: false })
    const r = await engine.save({ ...w, trigger: { ...w.trigger, time } })
    return r.ok ? reply(th ? `Seri, ${clock12(time)}-ku maathiten.` : `Changed to ${clock12(time)}, ${daysText(w.trigger.days)}.`) : reply(r.errors.join(' '), { ok: false })
  }
  const steps = [...w.steps]
  for (const a of also) if (!steps.some((x) => x.label === label(a))) steps.push({ ...stepFor(a, steps.length, w.trigger.time), id: `s${Date.now()}${steps.length}` })
  if (steps.length === w.steps.length) return reply('That is already part of this schedule.')
  const r = await engine.save({ ...w, steps, source: 'assistant' })
  return r.ok ? reply(`${th ? 'Adhe time-la add panniten' : `Added to the ${clock12(w.trigger.time)} schedule`}: ${also.map(label).join(', ')}.`) : reply(r.errors.join(' '), { ok: false })
}

async function capability(t: string): Promise<string | null> {
  if (!/^(what (all )?can you do|can you .+|enna ellam pannuva|unnala enna panna mudiyum)$/.test(t)) return null
  const songs = (await lib.listTracks()).length
  const z = loadZoho()
  const mail = !z.enabled ? 'Zoho Mail is switched off (Settings → Plugins).' : isConnected(z) ? 'Zoho Mail is connected (read-only).' : 'Zoho Mail sign-in has expired or isn’t connected (Settings → Plugins → Connect).'
  if (/^can you (play|find|search).*(song|music|paatu)/.test(t)) return `Yes. I play songs saved in your library (${songs} right now): by title, movie, singer, mood or language. For a song you haven’t saved, I give you a YouTube search link; paste the video link here and I’ll add it.`
  if (/(read|check).*(e?mails?|inbox)/.test(t)) return `I can list unread mail, find mail by sender or topic, show today’s mail and point out key lines. I can’t send, delete or translate mail. ${mail}`
  if (/attachment/.test(t)) return `I can list and download mail attachments, but I can’t read or summarise what is inside them. ${mail}`
  if (/(automate|routine|schedule)/.test(t)) return 'Yes: daily or weekly reminders, tasks, notes, summaries and dark/light mode. They run while the app is open; a phone web app can’t reliably run them once it is fully closed.'
  if (/^(what|enna|unnala)/.test(t)) return `On this device I can:\n• Notes, tasks, reminders, alarms, calendar, focus timers\n• Play your ${songs} saved song${songs === 1 ? '' : 's'}, queues by mood, playlists, sleep timer\n• Chess and other games\n• Dark/light mode, now or daily (while the app is open)\n• Mail: ${mail}\n• Plugins ready: ${PLUGINS.filter((p) => p.ops && ['connected', 'ready'].includes(status(p.id))).map((p) => p.name).join(', ')}`
  return null
}

export async function followFlow(textIn: string, source: 'chat' | 'voice', exec: Exec): Promise<Reply | null> {
  const t = textIn.toLowerCase().replace(/[’‘]/g, "'").replace(/[!?.,]+/g, ' ').replace(/\s+/g, ' ').trim()
  const th = THANGLISH.test(t)
  const ctx = await loadContext()

  const cap = await capability(t); if (cap) return reply(cap)

  // ---- the songs from the last import
  if (ctx.lastImport && /\b(what|which|show|list|name|enna|andha|antha|those)\b.*\b(songs?|paatu|ones)\b|\b(songs?|paatu) (enna|yenna)\b|^(what|which) (are|were) (they|those)$/.test(t) && !/\b(queue|next|playing|play|podu|mail)\b/.test(t)) {
    const byId = new Map((await lib.listTracks()).map((x) => [x.id, x]))
    const wantOld = /\b(already|existing|old|duplicate)\b/.test(t)
    const ids = wantOld ? ctx.lastImport.existing : ctx.lastImport.added
    const names = ids.map((id) => byId.get(id)?.title).filter(Boolean) as string[]
    if (!names.length) return reply(th ? 'Last import-la pudhu songs edhum add aagala.' : `The last import added no ${wantOld ? 'previously saved' : 'new'} songs.`)
    await patchContext({ pickSong: ids })
    return reply(`${th ? `Last import-la ${wantOld ? 'already irundha' : 'pudhusa add aana'} ${names.length} song${names.length === 1 ? '' : 's'}:` : `The ${names.length} song${names.length === 1 ? '' : 's'} ${wantOld ? 'that were already saved' : 'newly added'} by the last import:`}\n${names.map((n, i) => `${i + 1}. ${n}`).join('\n')}`)
  }

  // ---- "explain it", "in Thanglish", "shorter" about the mail that was just shown
  if (EXPLAIN.test(t) || SHORTER.test(t) || THANGLISH_ONLY.test(t)) {
    if (!ctx.lastMail) return /\b(mail|email)\b/.test(t) || t === 'puriyala' ? reply(th ? 'Edha explain pannanum? Mudhalla “mail from <peyar>” kelunga.' : 'Which one? Ask for a mail first, like “mail from Divya”.') : null
    const thanglish = /\b(thanglish|tanglish|tamil|puriyala|pannu|sollu|ah)\b/.test(t) || !!ctx.mailThanglish
    await patchContext({ mailThanglish: thanglish })
    return reply(explainMail(ctx.lastMail, { thanglish, short: SHORTER.test(t) }))
  }
  if (/\b(summari[sz]e|read|explain)\b.*\battachments?\b/.test(t)) {
    return reply(ctx.lastMail?.attachments.length ? `I can’t read inside attachments. The last mail has: ${ctx.lastMail.attachments.join(', ')}. Tap one on its card to download it.` : 'I can list and download attachments, but I can’t read or summarise what is inside them.', { ok: false })
  }

  // ---- run the mail request again after reconnecting
  if (ctx.pendingMail && /^(retry|try again|done|connected|reconnected|reconnect panniten|connect panniten|marubadi (paaru|try pannu))$/.test(t)) {
    const p = ctx.pendingMail; await patchContext({ pendingMail: undefined })
    return exec(p.action, p.params, { source })
  }

  // ---- recurring schedules, however they are worded
  const cancel = parseThemeCancel(textIn)
  if (cancel) {
    const mine = (await engine.list()).filter((w) => cancel.some((x) => w.source === themeSource(x)))
    if (!mine.length) return reply('There is no theme automation to cancel.')
    for (const w of mine) await engine.remove(w.id)
    const left = (await engine.list()).filter((w) => mine.some((m) => m.id === w.id))
    return left.length ? reply('I couldn’t remove that automation.', { ok: false }) : reply(th ? `${mine.map((w) => w.name).join(', ')} automation cancel panniten.` : `Cancelled: ${mine.map((w) => w.name).join(', ')}.`)
  }
  if (ctx.pendingSchedule) {
    const p = ctx.pendingSchedule; await patchContext({ pendingSchedule: undefined })
    const ans = /^(?:(\d{1,2}(?:[:.]\d{2})?) ?)?(am|pm|morning|evening|night|kaalaila|kaalai)?$/.exec(t)
    if (ans && (ans[1] || ans[2])) {
      const when = readClock(`${ans[1] ?? p.hour} ${ans[2] ?? ''}`).time
      const parsed = parseSchedule(p.text)
      if (when && parsed && 'slots' in parsed) return saveSchedule(p.text, parsed.slots.map((x) => (x.time ? x : { ...x, time: when, ambiguousHour: undefined })), th, source, exec)
    }
  }
  if (ctx.lastSchedule && Date.now() - ctx.lastSchedule.at < RECENT) { const r = await editSchedule(t, ctx.lastSchedule.ids, th); if (r) return r }
  const sch = parseSchedule(textIn)
  if (sch && 'unsupported' in sch) return reply(sch.unsupported, { ok: false })
  // Thanglish with no clock time is left to the Thanglish flow, which words the Settings default in Thanglish.
  if (sch && !(th && sch.slots.every((x) => !x.time && x.ambiguousHour === undefined))) return saveSchedule(textIn, sch.slots, th, source, exec)

  // ---- a song, movie or singer by name
  const play = parsePlayName(textIn)
  if (play) return exec('playMusic', { mode: 'search', query: play.query, choose: !play.many, thanglish: play.thanglish }, { source })
  return null
}
