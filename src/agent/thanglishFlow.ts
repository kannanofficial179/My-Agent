/**
 * Acts on Thanglish / Tamil / mixed messages. It understands the request (nlp/thanglish), then performs it only through the
 * validated action registry, and words the answer from what really happened — never "done" unless the action succeeded and was verified.
 */
import { useApp } from '@/store/app'
import { usePA } from '@/pa/store'
import { addDays, dateKey } from '@/pa/logic'
import type { ChatCard } from '@/db/types'
import { loadContext, patchContext } from './context'
import { T, dayWord, replyLang, themeWord, whenPhrase, type Key, type RLang, type Style } from './i18n'
import { learnLanguage, rememberedLang } from './memory'
import { mergeWhen, resolveWhen, type ParsedWhen } from './nlp/dates'
import { parseThanglish, type ThParse } from './nlp/thanglish'
import { fromZoned, toZoned } from './nlp/tz'
import { engine } from './workflow/engine'
import type { Reply } from './dialogue'

export interface FlowDeps {
  exec: (action: string, params: unknown, o?: { confirmed?: boolean; source?: 'chat' | 'voice' }) => Promise<Reply>
  /** Re-enter the normal pipeline with an English command (used for "paatu podu"). */
  again: (text: string) => Promise<Reply>
}
const TOPIC_TTL = 12 * 3600_000
const reply = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, source: 'local', ok: true, ...extra })
const PARTS = ['morning', 'afternoon', 'evening'] as const

export async function thanglishFlow(text: string, now: Date, source: 'chat' | 'voice', d: FlowDeps): Promise<Reply | null> {
  const s = useApp.getState().settings; const tz = s.timezone
  const nowZ = toZoned(now, tz)
  const th = parseThanglish(text, nowZ)
  if (!th) return null
  const ctx = await loadContext()
  const l: RLang = replyLang(th.lang, s.replyLang, (await rememberedLang()) ?? (ctx.lastLang as 'thanglish' | 'ta' | undefined)); const st: Style = s.replyStyle
  const t = (k: Key, v: Record<string, string | number | undefined> = {}) => T(l, st, k, v)
  void learnLanguage(th.lang); await patchContext({ lastLang: th.lang })

  switch (th.intent) {
    case 'music': return d.again(th.english!)
    case 'theme_now': {
      const theme = th.themes![0].theme; const r = await d.exec('changeTheme', { theme }, { source })
      return r.ok ? reply(t('themeNow', { theme: themeWord(l, theme) })) : reply(t('failed', { reason: r.text }), { ok: false })
    }
    case 'theme_auto': return themeAuto(th, l, st, source, d)
    case 'done': {
      if (!th.query && !ctx.lastTask) return reply(t('taskWhich'), { chips: ['Show my tasks'] })
      const r = await d.exec('completeTask', th.query ? { query: th.query } : { id: ctx.lastTask!.id }, { source })
      if (!r.ok) return reply(t('failed', { reason: r.text }), { ok: false })
      return reply(t('taskDone', { task: r.cards?.[0]?.title ?? ctx.lastTask?.title ?? th.query ?? '' }), { cards: r.cards })
    }
    case 'whats_on': return whatsOn(th, l, st, nowZ)
    case 'save_note': {
      const body = th.query ?? (ctx.topic && Date.now() - ctx.topic.at < TOPIC_TTL ? ctx.topic.items.join(', ') : '')
      if (!body) { await patchContext({ frame: { kind: 'note', when: { consumed: [] }, asking: 'title' } }); return reply(t('askNote')) }
      const r = await d.exec('createNote', { title: body.slice(0, 80), body: body.length > 80 ? body : undefined }, { source })
      return r.ok ? reply(t('noteSaved'), { cards: r.cards }) : reply(t('failed', { reason: r.text }), { ok: false })
    }
    case 'task_add': {
      if (!th.query) { await patchContext({ frame: { kind: 'task', when: th.when, asking: 'title' } }); return reply(t('askTask')) }
      const r = await d.exec('createTask', { title: th.query, due: th.when.date }, { source })
      return r.ok ? reply(t('taskAdded', { task: th.query }), { cards: r.cards }) : reply(t('failed', { reason: r.text }), { ok: false })
    }
    case 'remember': { if (!th.fact) return reply(t('notUnderstood'), { ok: false }); const r = await d.exec('rememberFact', { text: th.fact }, { source }); return r.ok ? reply(t('remembered', { fact: th.fact }), { cards: r.cards }) : reply(t('failed', { reason: r.text }), { ok: false }) }
    case 'forget': return th.query ? d.exec('forgetMemory', { query: th.query }, { source }) : reply(t('notUnderstood'), { ok: false })
    case 'statement': {
      await patchContext({ topic: { items: th.items, when: th.when, at: Date.now(), lang: th.lang } })
      const when = th.when.date ? dayWord(l, th.when.date, nowZ) + (th.when.partOfDay ? ` ${th.when.partOfDay}` : '') : ''
      return reply(t('topicNoted', { when, what: th.items.join(' & ') }).replace(/\s{2,}/g, ' '), { chips: l === 'en' ? ['Remind me in the morning', 'No need'] : ['Morning remind pannu', 'Venam'] })
    }
    case 'reminder': return remind(th, l, st, nowZ, now, source, d)
    default: return null
  }
}

async function themeAuto(th: ThParse, l: RLang, st: Style, source: 'chat' | 'voice', d: FlowDeps): Promise<Reply> {
  const lines: string[] = []; let allOk = true; const cards: ChatCard[] = []
  for (const x of th.themes!) {
    const r = await d.exec('setThemeAutomation', { theme: x.theme, time: x.time }, { source })
    if (!r.ok) { allOk = false; lines.push(T(l, st, 'failed', { reason: r.text })); continue }
    const data = r.cards?.[0]; if (data) cards.push(data)
    // the saved automation (verified by the action) decides the wording, not the request
    const wf = (await engine.list()).find((q) => q.source === `theme:${x.theme}`)
    const time = wf && wf.trigger.type === 'schedule' ? wf.trigger.time : x.time ?? ''
    const key: Key = /already/.test(r.text) ? 'themeExists' : /^changed/.test(r.text) ? 'themeChanged' : 'themeSet'
    lines.push(T(l, st, key, { theme: themeWord(l, x.theme), time }))
  }
  return reply(lines.join('\n'), { cards: cards.length ? cards : undefined, ok: allOk, chips: ['Open automations'] })
}

async function remind(th: ThParse, l: RLang, st: Style, nowZ: Date, now: Date, source: 'chat' | 'voice', d: FlowDeps): Promise<Reply> {
  const s = useApp.getState().settings; const tz = s.timezone
  const ctx = await loadContext()
  const topic = ctx.topic && Date.now() - ctx.topic.at < TOPIC_TTL ? ctx.topic : undefined
  const items = th.items.length ? th.items : topic?.items ?? []
  let when: ParsedWhen = th.hasWhen || !topic ? th.when : th.when
  if (topic && !th.items.length) when = mergeWhen(topic.when, th.when)        // "Morning remind pannu" after "Naalaikku QMS poganum"
  else if (topic && !when.date && topic.when.date) when = { ...when, date: topic.when.date, consumed: when.consumed }
  const t = (k: Key, v: Record<string, string | number | undefined> = {}) => T(l, st, k, v)
  const title = items.join(' & ')
  if (!items.length) { await patchContext({ frame: { kind: 'reminder', when, asking: 'title', hint: when.partOfDay === 'night' ? 'evening' : when.partOfDay } }); return reply(t('askTitle'), { chips: ['Cancel'] }) }

  // "morning" with no exact time → the saved default for that part of the day; if there is none, ask
  const defaults = { morning: s.morningReminderTime, afternoon: s.afternoonReminderTime, evening: s.eveningReminderTime }
  if (!when.time && when.ambiguousHour === undefined && when.partOfDay && (PARTS as readonly string[]).includes(when.partOfDay)) {
    const dflt = defaults[when.partOfDay as typeof PARTS[number]]
    if (/^\d{2}:\d{2}$/.test(dflt)) when = { ...when, time: dflt, partOfDay: undefined }
  }
  const r = resolveWhen(when, nowZ)
  if (r.missing) {
    await patchContext({ frame: { kind: 'reminder', title, when, asking: r.missing === 'ampm' ? 'ampm' : 'time', hint: when.partOfDay === 'night' ? 'evening' : when.partOfDay } })
    return reply(when.partOfDay === 'morning' && !when.time ? t('askTimeMorning') : t('askTime', { what: title }), { chips: ['8 AM', '12 PM', '6 PM'] })
  }
  const at = when.offsetMs !== undefined ? new Date(now.getTime() + when.offsetMs) : fromZoned(r.at!, tz)      // "in 30 minutes" is an instant; a wall-clock time is read in the chosen zone
  if (at.getTime() <= now.getTime() - 60000) return reply(t('past'), { ok: false })
  const out = await d.exec('createReminder', { title, at: at.getTime(), idempotencyKey: `th:${title.toLowerCase()}@${at.getTime()}` }, { source })
  if (!out.ok) return reply(t('failed', { reason: out.text }), { ok: false })
  await patchContext({ topic: undefined, frame: undefined })
  const phrase = whenPhrase(l, toZoned(at, tz), nowZ)
  return reply(/already exists/i.test(out.text) ? t('reminderExists', { when: phrase }) : t('reminderSet', { when: phrase, what: title }), { cards: out.cards, chips: l === 'en' ? ['Show my reminders'] : ['Reminders paaru'] })
}

function whatsOn(th: ThParse, l: RLang, st: Style, nowZ: Date): Reply {
  const pa = usePA.getState(); const day = th.when.date ?? dateKey(nowZ); const today = dateKey(nowZ)
  const phrase = dayWord(l, day, nowZ)
  const lines: string[] = []
  for (const tk of pa.tasks.filter((x) => !x.done && (x.due === day || (day === today && !!x.due && x.due < today)))) lines.push(`☐ ${tk.title}${tk.due && tk.due < day ? ' (overdue)' : ''}`)
  for (const e of pa.events.filter((x) => x.date === day).sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''))) lines.push(`📅 ${e.start ? `${e.start} ` : ''}${e.title}`)
  for (const r of pa.reminders.filter((x) => !x.done && dateKey(toZoned(new Date(x.at), useApp.getState().settings.timezone)) === day).sort((a, b) => a.at - b.at)) lines.push(`⏰ ${toZoned(new Date(r.at), useApp.getState().settings.timezone).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })} ${r.title}`)
  if (!lines.length) return reply(T(l, st, 'nothingOn', { when: phrase }), { chips: l === 'en' ? ['Add a task'] : ['Task add pannu'] })
  return reply(`${T(l, st, 'whatsOn', { when: phrase })}\n${lines.join('\n')}`, { cards: [{ kind: 'tasks', title: day === today ? 'Today' : day === addDays(today, 1) ? 'Tomorrow' : day, lines, link: '/' }] })
}

/** The thing to be reminded about, taken from a Thanglish answer to "what should I remind you about?". */
export function thanglishTitle(text: string, now: Date): string {
  const th = parseThanglish(text, now); return th && th.items.length ? th.items.join(' & ') : text
}
