import type { ChatCard } from '@/db/types'
import { useApp } from '@/store/app'
import { getChessBridge } from './bridges'
import { currentPath } from './nav'
import { loadContext, patchContext, type Frame } from './context'
import { lookup } from './knowledge'
import { mergeWhen, parseTimeAnswer, parseWhen, resolveWhen, type ParsedWhen } from './nlp/dates'
import { recognize, type Recognized } from './nlp/intents'
import { parseMusic } from './nlp/music'
import { webSearch } from './online'
import { runAction } from './pipeline'
import type { Outcome } from './actions/types'

export interface Reply {
  text: string
  cards?: ChatCard[]
  source: 'local' | 'app' | 'knowledge' | 'online'
  pendingConfirm?: boolean
  chips?: string[]
  signal?: 'new_conversation'
  ok?: boolean
}
export interface HandleOptions { now?: Date; source?: 'chat' | 'voice' }

/** Pluggable pre-processor so the workflow module can claim compound / automation requests without a circular import. */
type Preprocessor = (text: string, now: Date, opts?: { when?: ParsedWhen; source?: 'chat' | 'voice' }) => Promise<Reply | null>
let preprocessor: Preprocessor | null = null
export const setPreprocessor = (p: Preprocessor | null) => { preprocessor = p }

const say = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, source: 'local', ok: true, ...extra })
const chipsFor = (...c: string[]) => c

// ---------------------------------------------------------------- outcome → reply
async function remember(action: string, o: Outcome) {
  if (o.status !== 'ok') return
  const d = o.result.data as { id?: string } | undefined
  const title = o.result.card?.title ?? ''
  if (!d?.id) return
  if (action === 'createReminder') await patchContext({ lastReminder: { id: d.id, title } })
  else if (action === 'createTask' || action === 'completeTask' || action === 'updateTask') await patchContext({ lastTask: { id: d.id, title } })
  else if (action === 'createNote' || action === 'updateNote') await patchContext({ lastNote: { id: d.id, title } })
  else if (action === 'createCalendarEvent') await patchContext({ lastEvent: { id: d.id, title } })
}

export async function exec(action: string, params: unknown, opts: { confirmed?: boolean; source?: 'chat' | 'voice' } = {}): Promise<Reply> {
  const o = await runAction(action, params, { source: opts.source ?? 'chat', confirmed: opts.confirmed })
  if (o.status === 'needs_confirmation') {
    await patchContext({ confirm: { action, params: o.params, text: o.message } })
    return { text: `${o.message}\n\nReply “yes” to confirm or “no” to cancel.`, source: 'app', pendingConfirm: true, chips: chipsFor('Yes, do it', 'No, cancel'), ok: true }
  }
  if (o.status === 'ok') {
    await remember(action, o)
    return { text: o.result.message, cards: o.result.card ? [o.result.card] : undefined, source: 'app', ok: true }
  }
  return { text: o.message, source: 'app', ok: false }
}

// ---------------------------------------------------------------- slot filling
async function askFor(frame: Frame, now: Date): Promise<Reply> {
  await patchContext({ frame })
  const w = frame.when
  const day = w.date ? ` ${w.date === parseWhen('today', now).date ? 'today' : w.date === parseWhen('tomorrow', now).date ? 'tomorrow' : `on ${w.date}`}` : ''
  const what = frame.kind === 'alarm' ? 'alarm' : frame.kind === 'event' ? 'event' : 'reminder'
  switch (frame.asking) {
    case 'title': return say(frame.kind === 'note' ? 'What should the note say?' : frame.kind === 'task' ? 'What is the task?' : `What should I remind you about?`, { chips: chipsFor('Cancel') })
    case 'ampm': return say(`Did you mean ${w.ambiguousHour} AM or ${w.ambiguousHour} PM?`, { chips: chipsFor(`${w.ambiguousHour} AM`, `${w.ambiguousHour} PM`) })
    case 'date': return say(frame.kind === 'event' ? 'Which day should I put it on?' : 'On which day?', { chips: chipsFor('Today', 'Tomorrow') })
    default: return say(`What time would you like me to set the ${what}${day}?`, { chips: chipsFor('9 AM', '12 PM', '6 PM') })
  }
}

/** Decide whether a scheduling-type request can run, or which single detail is still missing. */
async function schedule(kind: Frame['kind'], title: string | undefined, when: ParsedWhen, now: Date, source: 'chat' | 'voice', hint?: Frame['hint']): Promise<Reply> {
  if (!title && kind !== 'alarm') return askFor({ kind, title, when, asking: 'title', hint }, now)
  if (kind === 'task') {
    await patchContext({ frame: undefined })
    const r = resolveWhen(when, now)
    return exec('createTask', { title, due: when.date ?? (r.at ? parseWhenKey(r.at) : undefined), dueTime: when.time }, { source })
  }
  if (kind === 'event') {
    const needDate = !when.date && !(when.offsetMs !== undefined)
    if (needDate) return askFor({ kind, title, when, asking: 'date', hint }, now)
    if (when.ambiguousHour !== undefined) return askFor({ kind, title, when, asking: 'ampm', hint }, now)
    const r = resolveWhen(when, now)
    const date = when.date ?? (r.at ? parseWhenKey(r.at) : undefined)
    await patchContext({ frame: undefined })
    return exec('createCalendarEvent', { title, date, start: when.time }, { source })
  }
  const r = resolveWhen(when, now)
  if (r.missing === 'ampm') return askFor({ kind, title, when, asking: 'ampm', hint }, now)
  if (r.missing) return askFor({ kind, title, when, asking: 'time', hint }, now)
  await patchContext({ frame: undefined })
  if (kind === 'alarm') {
    const at = r.at!; const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
    return exec('scheduleAlarm', { time, label: title }, { source })
  }
  return exec('createReminder', { title, at: r.at!.getTime() }, { source })
}
const parseWhenKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

async function continueFrame(frame: Frame, text: string, rec: Recognized, now: Date, source: 'chat' | 'voice'): Promise<Reply | null> {
  const t = text.trim()
  if (rec.intent === 'no' || /^cancel\b/i.test(t)) { await patchContext({ frame: undefined }); return say('Okay, I cancelled that.') }
  // A clearly different request abandons the half-finished one.
  if (rec.intent !== 'unknown' && rec.intent !== 'yes' && rec.confidence >= 0.8 && !(frame.asking === 'title' && rec.intent === 'create_note')) {
    const same = ['create_reminder', 'create_task', 'create_event', 'set_alarm'].includes(rec.intent)
    if (!same || rec.entities.title) { await patchContext({ frame: undefined }); return null }
  }
  if (frame.kind === 'workflow') {
    const ans = parseTimeAnswer(t, now, frame.hint)
    if (!(ans.time || ans.ambiguousHour !== undefined || ans.date)) return say('Sorry, I didn’t catch the time. Try “10 AM”.', { chips: chipsFor('Cancel') })
    const merged = mergeWhen(frame.when, ans); await patchContext({ frame: undefined })
    return preprocessor ? preprocessor(frame.title ?? '', now, { when: merged, source }) : null
  }
  if (frame.asking === 'title') return schedule(frame.kind, t.replace(/^(to|about|that)\s+/i, ''), frame.when, now, source, frame.hint)
  const ans = frame.asking === 'date' ? parseWhen(t, now) : parseTimeAnswer(t, now, frame.hint ?? frame.when.partOfDay)
  const merged = mergeWhen(frame.when, ans)
  if (frame.asking === 'ampm' && ans.time === undefined && ans.ambiguousHour === undefined && /\bam\b/i.test(t)) merged.time = `${String(merged.ambiguousHour! % 12).padStart(2, '0')}:00`
  const progressed = !!(ans.time || ans.date || ans.offsetMs !== undefined || ans.partOfDay || ans.ambiguousHour !== undefined)
  if (!progressed) return say(frame.asking === 'date' ? 'Sorry, I didn’t catch the day. Try “tomorrow” or “Friday”.' : 'Sorry, I didn’t catch the time. Try “10 AM” or “18:30”.', { chips: chipsFor('Cancel') })
  merged.ambiguousHour = merged.time ? undefined : merged.ambiguousHour
  return schedule(frame.kind, frame.title, merged, now, source, frame.hint)
}

// ---------------------------------------------------------------- helpers
const levelName = (n: number) => (n <= 2 ? 'easy' : n <= 4 ? 'medium' : n <= 6 ? 'hard' : 'expert')
const chessActive = () => !!getChessBridge()?.isActive()
const onSudoku = () => currentPath() === '/g/sudoku'

const HELP = [
  'I can work with your whole app — all on this device:',
  '• Notes, tasks, reminders, alarms, calendar events and focus timers',
  '• Open any game, start Sudoku, or play chess against Stockfish (“Let’s play chess”, “You play Black”, “e4”)',
  '• Hints, undo, game analysis and explanations of the AI’s moves',
  '• Progress summaries and settings (“switch to dark mode”)',
  '• Automations (“Every morning at 8 show my tasks”)',
].join('\n')

// ---------------------------------------------------------------- main entry
export async function handleMessage(textIn: string, opts: HandleOptions = {}): Promise<Reply> {
  const now = opts.now ?? new Date()
  const source = opts.source ?? 'chat'
  const text = textIn.trim()
  if (!text) return say('Say something and I will help.')
  const ctx = await loadContext()
  const rec = recognize(text, now, { activeGame: chessActive() ? 'chess' : onSudoku() ? 'sudoku' : null, page: currentPath() })

  // 1. pending confirmation
  if (ctx.confirm) {
    const c = ctx.confirm
    if (rec.intent === 'yes') { await patchContext({ confirm: undefined }); return exec(c.action, c.params, { confirmed: true, source }) }
    await patchContext({ confirm: undefined })
    if (rec.intent === 'no') return say('Okay — I did not do that.')
  }
  // 2. pending offer ("Turn on web search?")
  if (ctx.offer) {
    const o = ctx.offer
    if (rec.intent === 'yes') {
      await patchContext({ offer: undefined })
      if (o.action === 'enableWebSearch') { await useApp.getState().patchSettings({ agentWebSearch: true }); return doSearch((o.params as { query: string }).query) }
      return exec(o.action, o.params, { source })
    }
    await patchContext({ offer: undefined })
    if (rec.intent === 'no') return say('No problem — I will stay offline.')
  }
  // 3. slot filling
  if (ctx.frame) {
    const r = await continueFrame(ctx.frame, text, rec, now, source)
    if (r) return r
  }
  // 3b. music
  { const mc = parseMusic(text, now, { chessActive: chessActive() })
    if (mc) {
      if (mc.action === '__invalid') return say(String(mc.params.error), { ok: false })
      if (mc.action === '__needUrl') return say('Paste the YouTube link in your message (for example “add https://youtu.be/… called My Song”) or use Add in the Music screen.', { chips: chipsFor('Open music') })
      const r = await exec(mc.action, mc.params, { source })
      if (r.ok && mc.action === 'playMusic') r.chips = chipsFor('Pause music', 'Next song', 'Add this song to my favourites')
      return r
    } }
  // 4. automations / compound requests
  if (preprocessor) { const r = await preprocessor(text, now, { source }); if (r) return r }

  const e = rec.entities
  switch (rec.intent) {
    // ---- personal
    case 'create_reminder': return schedule('reminder', e.title, e.when ?? { consumed: [] }, now, source)
    case 'set_alarm': return schedule('alarm', e.title, e.when ?? { consumed: [] }, now, source)
    case 'create_event': return schedule('event', e.title, e.when ?? { consumed: [] }, now, source)
    case 'create_task': return schedule('task', e.title, e.when ?? { consumed: [] }, now, source)
    case 'create_note': {
      if (!e.title && !e.body) return askFor({ kind: 'note', when: { consumed: [] }, asking: 'title' }, now)
      return exec('createNote', { title: e.title?.slice(0, 80), body: e.body }, { source })
    }
    case 'search_notes': {
      if (!e.query && ctx.lastNote) return exec('searchNotes', { query: ctx.lastNote.title }, { source })
      return exec('searchNotes', { query: e.query ?? '' }, { source })
    }
    case 'delete_notes': return exec('deleteAllNotes', {}, { source })
    case 'delete_note': return exec('deleteNote', { query: e.query }, { source })
    case 'list_tasks': return exec('searchTasks', { filter: e.filter ?? 'pending' }, { source })
    case 'list_reminders': return exec('listReminders', {}, { source })
    case 'complete_task': {
      if (e.query) return exec('completeTask', { query: e.query }, { source })
      if (ctx.lastTask) return exec('completeTask', { id: ctx.lastTask.id }, { source })
      return say('Which task did you finish? Tell me its name, or say “show my tasks”.', { chips: chipsFor('Show my tasks') })
    }
    case 'start_focus': return exec('startFocusSession', { minutes: e.minutes ?? useApp.getState().settings.focusMinutes ?? 25 }, { source })
    case 'stop_focus': return exec('stopFocusSession', {}, { source })

    // ---- navigation, games
    case 'open_page': return exec('navigateTo', { path: e.page }, { source })
    case 'list_workflows': return exec('navigateTo', { path: '/workflows' }, { source })
    case 'start_game': return exec('startGame', { game: e.game, level: e.level ? levelName(e.level) : undefined }, { source })
    case 'switch_game': return exec('switchGame', { game: e.game }, { source })
    case 'resume_game': return exec('resumeGame', { game: e.game ?? 'chess' }, { source })

    // ---- chess
    case 'start_chess': {
      const r = await exec('startChessMatch', { color: e.color ?? 'w', level: e.level }, { source })
      if (r.ok) r.chips = chipsFor('Make it harder', 'You play Black', 'Give me a hint')
      return r
    }
    case 'chess_color': return e.color === 'random' ? say('Tell me “you play White” or “you play Black”.') : exec('setPlayerColor', { color: e.color }, { source })
    case 'chess_difficulty': return exec('setChessDifficulty', e.level ? { level: e.level } : { delta: e.levelDelta ?? 1 }, { source })
    case 'chess_move': return exec('makeChessMove', { move: e.move }, { source })
    case 'chess_why': return exec('explainLastChessMove', {}, { source })
    case 'chess_status': return exec('getChessPosition', {}, { source })
    case 'chess_analyse': return exec('analyseChessGame', {}, { source })
    case 'chess_resign': return exec('resignChessMatch', {}, { source })
    case 'hint':
      if (chessActive()) return exec('requestChessHint', {}, { source })
      if (onSudoku()) return exec('requestPuzzleHint', {}, { source })
      return say('Open a chess game or a Sudoku first, then ask me for a hint.', { chips: chipsFor('Let’s play chess', 'Open Sudoku') })
    case 'undo': return chessActive() ? exec('undoChessMove', {}, { source }) : say('There is no chess move to undo right now.')
    case 'restart': return chessActive() || currentPath() === '/play' ? exec('restartChessMatch', {}, { source }) : say('There is no game on screen to restart. Say “let’s play chess” to start one.')

    // ---- progress, app
    case 'check_progress': return exec(e.period === 'week' || /\bweek\b/i.test(text) ? 'getWeeklyProgress' : /\b(summary|my day)\b/i.test(text) ? 'showDailySummary' : 'getDailyProgress', {}, { source })
    case 'change_theme': return exec('changeTheme', { theme: e.theme ?? 'toggle' }, { source })
    case 'clear_history': return exec('clearAssistantHistory', {}, { source })
    case 'new_conversation': return say('Started a fresh conversation.', { signal: 'new_conversation' })

    // ---- knowledge
    case 'explain': return explain(e.topic ?? text)
    case 'web_search': return doSearch(e.query ?? text)

    // ---- small talk
    case 'help': return say(HELP, { chips: chipsFor('Show my tasks', 'Let’s play chess', 'Open Sudoku') })
    case 'greeting': return say('Hi! What would you like to do — notes, tasks, a game of chess?', { chips: chipsFor('Show my tasks', 'Let’s play chess', 'What can you do?') })
    case 'thanks': return say('You’re welcome! 😊')
    case 'yes': return say('Yes to what? Tell me what you’d like me to do.')
    case 'no': return say('Okay.')
    default: {
      const r = await exec('searchApplication', { query: text }, { source })
      if (r.cards?.length) return r
      return say(`I’m not sure what you meant by “${text.length > 60 ? `${text.slice(0, 60)}…` : text}”. I understand things like “remind me to call Sam tomorrow at 10 AM”, “open Sudoku” or “let’s play chess”.`, { chips: chipsFor('What can you do?', 'Show my tasks') })
    }
  }
}

async function explain(topic: string): Promise<Reply> {
  const k = lookup(topic)
  if (k) {
    await patchContext({ lastTopic: k.title })
    return { text: k.text, source: 'knowledge', ok: true, cards: [{ kind: 'knowledge', title: k.title, lines: ['Offline knowledge'] }] }
  }
  return say(`I don’t have an offline explanation for “${topic}” yet.${useApp.getState().settings.agentWebSearch ? ' Let me look it up…' : ' If you allow web search (only your search words are sent), I can look it up.'}`, { chips: chipsFor(`Search the web for ${topic}`) })
}

async function doSearch(query: string): Promise<Reply> {
  const s = useApp.getState().settings
  if (!s.agentWebSearch) {
    await patchContext({ offer: { action: 'enableWebSearch', params: { query }, text: 'Allow web search' } })
    return say(`I can search Wikipedia for “${query}”, but that needs the internet. Only the search words would be sent — never your notes or tasks. Allow web search?`, { chips: chipsFor('Yes, allow', 'No thanks') })
  }
  const r = await webSearch(query)
  if (!r.ok) return say(r.message, { ok: false })
  return { text: `${r.text}\n\nSource: ${r.source} — ${r.url}`, source: 'online', ok: true, cards: [{ kind: 'web', title: r.title, link: r.url, lines: [`Source: ${r.source}`] }] }
}

