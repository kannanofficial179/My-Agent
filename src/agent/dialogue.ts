import { controlFlow } from '@/control/bobo'
import { commandFlow } from '@/commands/run'
import { modulesForMessage, moduleLabel } from '@/privacy/modules'
import { lockedOf } from '@/privacy/store'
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
import * as musicLib from '@/music/library'
import { tryCalc } from './nlp/calc'
import { buildPlan, describePlan } from './planner'
import { llmAssist, llmEnabled } from './llm'
import type { Outcome } from './actions/types'
import { answerAsEnglish, detectLang, parseThanglish } from './nlp/thanglish'
import { fromZoned, toZoned } from './nlp/tz'
import { thanglishFlow, thanglishTitle } from './thanglishFlow'
import { musicFlow } from './musicFlow'
import { pluginFlow, route as pluginRoute } from './pluginFlow'
import { followFlow } from './followFlow'
import { automationFlow, reviseConfirm } from './workflow/flow'
import { parseWorkflow } from './workflow/nl'
import { followUp, recordOutcome } from './followUp'
import { personalFlow } from './personalMemory'
import { auditFlow } from './auditFlow'
import { playlistFlow } from './playlistFlow'
import { pageContext, type PageContext } from './page/context'
import { pageFlow } from './page/flow'
import { screenFlow } from './page/screen'
import { atStep } from './activity'
import { redact } from './mailText'
import { parseApp, runApp } from './appControl'
import { parseIntegration } from './integrationFlow'
import { imageFlow } from '@/imageStudio/flow'
import { aboutElsewhere, visualFlow } from '@/visual/flow'
import { parseNeuro } from '@/games/neuroquest/chat'
import { parseBudget, parseExpenseReply } from '@/budgets/chat'
import { clearPendingExpense, duplicateIds, getPendingExpense, heldRepeat, lastExpense, resolveExpense } from './actions/budgets'
import { parseMoney, plain, readWho, type Ctx as MoneyCtx } from '@/budgets/talk'
import { loans as moneyLoans } from '@/budgets/insight'
import { useBudgets } from '@/budgets/store'
import { getSave } from '@/db/games'
import { parseSchedule } from './schedule'
import { parseDj } from './nlp/musicDj'
import { parsePlayName } from './nlp/playName'
import { asksStreaming } from '@/music/streaming'
import { settingsCommand } from './settingsCommand'
import { parseStreaming, parseVideoToCloud } from '@/streaming/commands'
import { T, replyLang } from './i18n'
import { chatFlow } from './chatFlow'
import { docFlow } from '@/files/flow'
import { parseCloud } from './cloudFlow'
import { useDrive } from '@/driving/store'
import { parseDrive } from '@/driving/voice'
import { nutritionAsk } from '@/nutrition/voice'
import { patchDocs } from '@/files/work'
import { keywords } from '@/files/facts'
import { talkFlow } from './talk/flow'
import { after, factsIn, rebuild, type Talk, type Topic } from './talk/state'
import { RETRY, type Aspect } from './talk/resolve'
import { featureById } from './talk/features'
import { conversationMessages } from './chatContext'
import { turnSignal } from './activity'
import { useFiles } from '@/files/store'
import { buildContext } from './chatContext'

export interface Reply {
  text: string
  cards?: ChatCard[]
  source: 'local' | 'app' | 'knowledge' | 'online'
  pendingConfirm?: boolean
  chips?: string[]
  signal?: 'new_conversation'
  ok?: boolean
  /** Files made, places an answer came from, earlier chats used, and who worded it. */
  files?: string[]; sources?: import('@/files/types').Source[]; recalled?: import('@/files/types').Recall[]; engine?: 'device' | 'provider'; usage?: import('./llm').Tokens; model?: string; drew?: string[]
  /** What it was about, for the messages that follow. */ topic?: Topic; aspect?: Aspect; item?: Talk['item']; both?: Topic[]; choose?: Talk['choose']; acted?: boolean
}
export interface HandleOptions { now?: Date; /** Files sent with this message, already read. */ files?: string[]; source?: 'chat' | 'voice'; /** Internal: do not look for custom Action Commands (this text was rewritten by one). */ noCommands?: boolean; /** Internal: this text is already one clause of a compound request. */ single?: boolean }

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
  if (action === 'createWorkflow') await patchContext({ lastSchedule: { ids: [d.id], at: Date.now() } })
  else if (/^(create|update)/.test(action)) await patchContext({ lastSchedule: undefined, wfDraft: undefined })   // "change it" now means the newer thing
  if (action === 'createReminder') await patchContext({ lastReminder: { id: d.id, title } })
  else if (action === 'createTask' || action === 'completeTask' || action === 'updateTask') await patchContext({ lastTask: { id: d.id, title } })
  else if (action === 'createNote' || action === 'updateNote') await patchContext({ lastNote: { id: d.id, title } })
  else if (action === 'createCalendarEvent') await patchContext({ lastEvent: { id: d.id, title } })
}

/** The words behind the action being run, so an unfinished request can be retried as it was asked. */
let asked = ''
export async function exec(action: string, params: unknown, opts: { confirmed?: boolean; source?: 'chat' | 'voice' } = {}): Promise<Reply> {
  const reply = await perform(action, params, opts)
  if (!reply.pendingConfirm) await recordOutcome(action, params, asked || action, reply)
  return reply
}
async function perform(action: string, params: unknown, opts: { confirmed?: boolean; source?: 'chat' | 'voice' }): Promise<Reply> {
  const o = await runAction(action, params, { source: opts.source ?? 'chat', confirmed: opts.confirmed })
  if (o.status === 'needs_confirmation') {
    await patchContext({ confirm: { action, params: o.params, text: o.message } })
    return { text: `${o.message}\n\nReply “yes” to confirm or “no” to cancel.`, source: 'app', pendingConfirm: true, chips: chipsFor('Yes, do it', 'No, cancel'), ok: true }
  }
  if (o.status === 'ok') {
    await remember(action, o)
    return { text: o.result.message, cards: o.result.card ? [o.result.card] : undefined, source: 'app', ok: true, ...o.result.reply }
  }
  return { text: o.message, source: 'app', ok: false, cards: o.status === 'failed' && o.result?.card ? [o.result.card] : undefined }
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
  if (kind === 'note') { await patchContext({ frame: undefined }); return exec('createNote', { title: title!.slice(0, 80), body: title!.length > 80 ? title : undefined }, { source }) }
  if (kind === 'task') {
    await patchContext({ frame: undefined })
    const r = resolveWhen(when, now)
    // "pay rent high priority" / "priority high" is how important it is, not part of the name
    const pr = /\s*[,-]?\s*(?:\b(?:with |set )?(high|low|normal|medium|urgent)\s+priority\b|\bpriority\s*(?:is |:)?\s*(high|low|normal|medium|urgent)\b)\s*$/i.exec(title ?? '')
    const level = (pr?.[1] ?? pr?.[2])?.toLowerCase()
    const priority = level === 'low' ? 'low' : level === 'high' || level === 'urgent' ? 'high' : level ? 'normal' : undefined
    if (pr && title && title.slice(0, pr.index).trim()) title = title.slice(0, pr.index).trim()
    return exec('createTask', { title, ...(priority ? { priority } : {}), due: when.date ?? (r.at ? parseWhenKey(r.at) : undefined), dueTime: when.time }, { source })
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
  const tz = useApp.getState().settings.timezone
  const r = resolveWhen(when, kind === 'reminder' ? toZoned(now, tz) : now)       // reminders are read in the chosen time zone (Asia/Kolkata by default)
  if (r.missing === 'ampm') return askFor({ kind, title, when, asking: 'ampm', hint }, now)
  if (r.missing) return askFor({ kind, title, when, asking: 'time', hint }, now)
  await patchContext({ frame: undefined })
  if (kind === 'alarm') {
    const at = r.at!; const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
    return exec('scheduleAlarm', { time, label: title }, { source })
  }
  const at = when.offsetMs !== undefined ? now.getTime() + when.offsetMs : fromZoned(r.at!, tz).getTime()
  return exec('createReminder', { title, at }, { source })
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
  // A fresh question ("how can I improve my logical thinking?") is not the answer to "what time?" — drop the half-finished request.
  if (frame.asking !== 'title' && (rec.intent === 'unknown' || rec.intent === 'explain') && /^(how|what|why|when|where|who|which|can you|could you|explain|tell me|teach|is |are |do |does |should )/i.test(t) && t.split(/\s+/).length >= 4) { await patchContext({ frame: undefined }); return null }
  if (frame.kind === 'workflow') {
    const ans = parseTimeAnswer(t, now, frame.hint)
    if (!(ans.time || ans.ambiguousHour !== undefined || ans.date)) return say('Sorry, I didn’t catch the time. Try “10 AM”.', { chips: chipsFor('Cancel') })
    const merged = mergeWhen(frame.when, ans); await patchContext({ frame: undefined })
    return preprocessor ? preprocessor(frame.title ?? '', now, { when: merged, source }) : null
  }
  // "Create a reminder" → "tomorrow morning": that is when, not what
  if (frame.asking === 'title' && /^(?=.)(?:(?:today|tonight|tomorrow|next \w+day)?\s*(?:morning|afternoon|evening|night)?\s*(?:at )?(?:\d{1,2}(?:[:.]\d{2})? ?(?:am|pm))?)$/i.test(t)) return askFor({ ...frame, when: mergeWhen(frame.when, parseWhen(t, now)) }, now)
  if (frame.asking === 'title') return schedule(frame.kind, t.replace(/^(to|about|that)\s+/i, ''), frame.when, now, source, frame.hint)
  const half = frame.asking === 'ampm' && frame.when.ambiguousHour !== undefined ? /^([ap])\.?\s?m\.?$/i.exec(t)?.[1] : undefined
  const ans = frame.asking === 'date' ? parseWhen(t, now) : parseTimeAnswer(half ? `${frame.when.ambiguousHour} ${half}m` : t, now, frame.hint ?? frame.when.partOfDay)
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
  '• Open any game, start Sudoku, or play chess against Intelligence (“Let’s play chess”, “You play Black”, “e4”)',
  '• Hints, undo, game analysis and explanations of the AI’s moves',
  '• Music: “play my music”, “next song”, or paste a song link to add it',
  '• Progress summaries and settings (“switch to dark mode”)',
  '• Small talk too — say hi, ask for a joke, the time or the date',
  '• Automations (“Every morning at 8 show my tasks”)',
  '• App health: “optimize now” checks the app and lists what it can fix',
].join('\n')


// ---------------------------------------------------------------- compound requests
const CLAUSE_SPLIT = /\s*(?:,\s*(?:and\s+)?(?:then\s+)?|;\s*|\s+and then\s+|\s+then\s+|\s+and\s+(?=(?:please\s+)?(?:play|start|open|show|set|remind|create|add|pause|stop|turn|switch|find|search|take|go|resume|skip|put|save|make|mark|complete|delete|plan|check|connect)\b))\s*/i
/** Splits a message into independent clauses only when EVERY clause is something the assistant understands on its own. */
async function compound(text: string, opts: HandleOptions, now: Date): Promise<Reply | null> {
  if (/\b(every|each|after i|when i|whenever|once i|before i|chess)\b/i.test(text)) return null       // automations and chess have their own handling
  const parts = text.split(CLAUSE_SPLIT).map((p) => p.trim()).filter((p) => p.split(/\s+/).length >= 2)
  if (parts.length < 2 || parts.length > 4) return null
  const ok = parts.every((p) => { const r = recognize(p, now, {}); return (r.intent !== 'unknown' && r.confidence >= 0.8 && !['yes', 'no', 'help', 'greeting', 'smalltalk', 'thanks', 'explain'].includes(r.intent)) || !!parseMusic(p, now, {}) || !!parseApp(p) })
  if (!ok) return null
  const replies: Reply[] = []
  for (const p of parts) {
    atStep(replies.length + 1, parts.length)
    const r = await handleMessage(p, { ...opts, single: true }); replies.push(r)
    if (r.pendingConfirm || r.chips?.includes('Cancel')) break                                   // waiting for the user: stop here, the rest is not run
  }
  const done = replies.length; const skipped = parts.length - done
  const lines = replies.map((r) => `${r.ok === false ? '✗' : '✓'} ${r.text.split('\n')[0]}`)
  const last = replies[replies.length - 1]
  return { text: lines.join('\n') + (skipped ? `\n\nI paused before the remaining ${skipped} step${skipped === 1 ? '' : 's'} — answer the question above, then ask again for those.` : ''), source: 'app', ok: replies.every((r) => r.ok !== false), pendingConfirm: last?.pendingConfirm, chips: last?.chips, cards: replies.flatMap((r) => r.cards ?? []) }
}

// ---------------------------------------------------------------- "which song?"
const shortTitle = (t: { title: string }) => (t.title.length > 38 ? `${t.title.slice(0, 37)}…` : t.title)
async function askWhichSong(): Promise<Reply> {
  const all = await musicLib.listTracks()
  if (!all.length) return say('Your music library is empty. Paste a song link here or in the Music screen and I’ll add it.', { chips: chipsFor('Open music') })
  if (all.length === 1) return exec('playMusic', { mode: 'search', query: all[0].title }, { source: 'chat' })
  const list = [...all].sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0) || b.addedAt - a.addedAt).slice(0, 8)
  await patchContext({ pickSong: list.map((t) => t.id) })
  const lines = list.map((t, i) => `${i + 1}. ${t.title}${t.artist ? ` — ${t.artist}` : ''}`)
  return say(`Which song would you like to play?\n${lines.join('\n')}`, { chips: [...list.slice(0, 5).map(shortTitle), 'Play all'] })
}
async function answerSongChoice(ids: string[], text: string, intent: string, now: Date, source: 'chat' | 'voice'): Promise<Reply | null> {
  const t = text.trim().toLowerCase().replace(/[.!?]+$/, '')
  if (intent === 'no' || /^(cancel|never ?mind|none|nothing|stop|forget it)$/.test(t)) { await patchContext({ pickSong: undefined }); return say('Okay, I won’t play anything.') }
  // a different, clearly music-related command takes over
  const mc = parseMusic(text, now, {}); if (mc && mc.action !== '__askSong') { await patchContext({ pickSong: undefined }); return null }
  if (/^(play )?(all|everything|them all|all of them|shuffle|surprise me|any|anything|you choose|random)( songs| music)?$/.test(t)) { await patchContext({ pickSong: undefined }); return exec('playMusic', { mode: 'all', shuffle: true }, { source }) }
  const ORD: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 }
  const digit = /^(?:number |no\.? |song |option )?(\d)(?:st|nd|rd|th)?$/.exec(t)?.[1]
  const word = /^(?:the )?(first|second|third|fourth|fifth|sixth|seventh|eighth|one|two|three|four|five|six|seven|eight)(?: one| song)?$/.exec(t)?.[1]
  const n = digit ? +digit : word ? ORD[word] : undefined
  const all = await musicLib.listTracks(); const byId = new Map(all.map((x) => [x.id, x]))
  let pick = n ? byId.get(ids[n - 1]) : undefined
  if (!pick) {
    const q = t.replace(/^(play|put on|the song|song|the|i want|i'd like|can you play)\s+/g, '').trim()
    const hits = q ? musicLib.searchTracks(all, q) : []
    pick = hits.find((h) => ids.includes(h.id)) ?? hits[0]
  }
  if (!pick) return say(`I couldn’t find “${text.length > 40 ? `${text.slice(0, 40)}…` : text}” in your library. Say a number from the list, a song name, or “cancel”.`, { chips: chipsFor('Play all', 'Cancel') })
  await patchContext({ pickSong: undefined })
  return exec('playMusic', { mode: 'search', query: pick.title }, { source })
}

// ---------------------------------------------------------------- small talk
let talkCount = 0
const pick = (list: string[]) => list[talkCount++ % list.length]
const JOKES = [
  'Why did the pawn go to the party? It heard there would be a promotion. ♟️',
  'Why don’t programmers like nature? Too many bugs. 🐛',
  'I told my computer I needed a break. Now it won’t stop sending me vacation ads.',
  'Why was the chess player calm during the storm? Nothing could rattle a rook.',
  'There are 10 kinds of people: those who understand binary and those who don’t.',
  'What is a chess player’s favourite snack? Pawn chips… and a little cheese for the fork.',
]
const TIPS = [
  'Try a 25 minute focus session — say “start a focus session”.',
  'Solve one puzzle to warm up your brain: say “open puzzles”.',
  'Say “play my music” and I’ll start your library while you work.',
  'Jot something down: “note: ideas for the weekend”.',
  'Challenge me to a game of chess: “let’s play chess”.',
]
function greeting(now: Date): string {
  const h = now.getHours(); const part = h < 5 ? 'Hello, night owl' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
  const name = useApp.getState().profile?.name
  return `${part}${name ? `, ${name}` : ''}! 👋 What would you like to do — notes, tasks, music, a game of chess?`
}
function smallTalkReply(talk: string | undefined, now: Date): Reply {
  const chips = chipsFor('Show my tasks', 'Let’s play chess', 'Play my music')
  switch (talk) {
    case 'how_are_you': return say(pick(['I’m doing great, thanks for asking! How can I help you today?', 'Running smoothly and ready to help. What’s on your mind?']), { chips })
    case 'who': return say('I’m Hobbay, your personal assistant. I live inside this app and can manage your notes, tasks, reminders and calendar, play chess with you, open games, control your music and run automations. Say “what can you do?” for the full list.', { chips })
    case 'creator': return say('I was built into this app as your personal assistant. I run on your device, so your notes and tasks stay yours.', { chips })
    case 'joke': return say(pick(JOKES), { chips: chipsFor('Another joke', 'Let’s play chess') })
    case 'time': return say(`It’s ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}.`, { chips })
    case 'date': return say(`Today is ${now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.`, { chips })
    case 'bye': return say(pick(['Goodbye! Come back any time. 👋', 'See you soon!', 'Take care — I’ll be here.']))
    case 'compliment': return say(pick(['Thank you, that’s kind! 😊', 'Glad I could help!', 'You’re making my day.']), { chips })
    case 'bored': return say(`Let’s fix that. ${pick(TIPS)}`, { chips: chipsFor('Let’s play chess', 'Open Sudoku', 'Play my music') })
    case 'sorry': return say('No worries at all!')
    case 'ok': return say(pick(['👍', 'Okay! Tell me whenever you need something.', 'Got it.']), { chips })
    case 'love': return say('That’s lovely to hear! 💛 Let me know what else I can do for you.', { chips })
    case 'tip': return say(pick(TIPS), { chips })
    default: return say(HELP, { chips })
  }
}

// ---------------------------------------------------------------- main entry
export async function handleMessage(textIn: string, opts: HandleOptions = {}): Promise<Reply> {
  const locked = lockedOf(modulesForMessage(textIn))
  if (locked.length) return { text: `${moduleLabel(locked[0])} is locked. Open it and unlock it first.`, source: 'local', ok: false }
  const signal = turnSignal(), began = Date.now(); const before = await loadContext(); const need = before.docs?.need?.at, choose = before.docs?.choose?.at
  // a chat from before this was kept, from another device, or one whose last turn was undone: worked out again from its messages
  if (!before.talk && !opts.single) { const t = rebuild(await conversationMessages()); if (t) await patchContext({ talk: t }) }
  const reply = await understand(textIn, opts)
  // a stopped answer that finishes late must not change what the next one is about
  if (opts.single || signal.aborted || reply.signal) return reply
  const now = await loadContext(); const act = now.lastDone && now.lastDone.at >= began ? now.lastDone.action : now.pending && now.pending.at >= began ? now.pending.action : undefined
  const file = reply.sources?.[0]?.name ?? (reply.files?.length ? useFiles.getState().files.find((f) => f.id === reply.files![0])?.name : undefined)
  reply.acted ??= !!act && (!file || !!reply.files?.length) && !reply.topic && act !== 'askFiles' ? true : undefined
  if (!reply.topic) reply.topic = file ? { title: file, by: 'files' } : act ? domainOf(act) : undefined
  const last = now.talk
  // something the person asked to have forgotten isn't kept as a fact of this chat either
  if (act === 'forgetMemory' && last?.facts.length) { const w = keywords(`${textIn} ${last.question ?? ''}`); last.facts = last.facts.filter((f) => !keywords(f).some((x) => w.includes(x))) }
  if (!(last?.question === textIn.trim().slice(0, 600) && last.answer === reply.text.slice(0, 4000) && last.turns !== before.talk?.turns)) await patchContext({ talk: after(last, textIn.trim(), { ...reply, sent: opts.files, aside: reply.source === 'local' && !reply.topic && !reply.choose }), ...(reply.ok && reply.text ? { lastReply: redact(reply.text).slice(0, 2000) } : {}) })
  // a question about a document is only open until something else is said
  const docs = (await loadContext()).docs; if ((need && docs?.need?.at === need) || (choose && docs?.choose?.at === choose)) await patchDocs({ need: undefined, choose: undefined })
  return reply
}
/** The names, budgets and expenses a sentence about money may refer to. */
function moneyContext(): MoneyCtx {
  const bs = useBudgets.getState(), open = bs.budgets.filter((b) => !b.archivedAt && b.kind !== 'personal')
  return { budgets: open.map((b) => { const ms = bs.members.filter((m) => m.budgetId === b.id && !m.removedAt); return { title: b.title, people: ms.map((m) => m.name), aliases: Object.fromEntries(ms.flatMap((m) => (m.aliases ?? []).map((x) => [x, m.name]))) } }), expenses: [...bs.expenses].reverse().map((e) => e.name), loans: [...new Set(moneyLoans(bs).filter((l) => l.left > 0).map((l) => l.entry.person!))], recent: !!lastExpense() }
}
/** Doing something with music makes music the subject. */
const domainOf = (action: string): Topic | undefined => { const id = /budget|Money|Spending/.test(action) || /budget/i.test(action) ? 'budget' : /chess/i.test(action) ? 'chess' : /focus/i.test(action) ? 'focus' : /workflow/i.test(action) ? 'automations' : /Music|Track|Playlist|Queue|Song/.test(action) ? 'music' : undefined; const f = featureById(id); return f && { title: f.title, id: f.id, by: 'action' } }
async function understand(textIn: string, opts: HandleOptions): Promise<Reply> {
  const now = opts.now ?? new Date()
  const source = opts.source ?? 'chat'
  const text = textIn.trim()
  if (!text && !opts.files?.length) return say('Say something and I will help.')
  // what was on screen when this was said (typed or spoken); moving on while it runs must not change its target
  const page = pageContext()
  const ctx = await loadContext()
  // an open playlist is "the playlist" for every playlist follow-up, whatever was talked about before
  if (page.entity?.type === 'playlist' && ctx.musicList?.playlistId !== page.entity.id && /\b(this|here|it|more|remaining|missing|rest|inga|indha|intha)\b/i.test(text)) Object.assign(ctx, await patchContext({ musicList: { playlistId: page.entity.id, at: Date.now() } }))
  // Thanglish / Tamil / mixed messages: answers to pending questions are understood as their English meaning, and a brand-new request drops a half-finished one.
  const lang = detectLang(text)
  let said = text
  if (lang !== 'en') {
    const th = parseThanglish(text, toZoned(now, useApp.getState().settings.timezone))
    const newRequest = !!th && th.intent !== 'none' && !(th.intent === 'reminder' && !th.items.length) && !(ctx.frame?.asking === 'title' && th.intent === 'statement')
    if (newRequest && (ctx.frame || ctx.pickSong)) { await patchContext({ frame: undefined, pickSong: undefined }); delete ctx.frame; delete ctx.pickSong }
    said = ctx.frame?.asking === 'title' && !newRequest ? thanglishTitle(text, now) : answerAsEnglish(text)
  }
  const rec = recognize(lang !== 'en' ? said : text, now, { activeGame: chessActive() ? 'chess' : onSudoku() ? 'sudoku' : null, page: currentPath() })
  // 1. pending confirmation
  if (ctx.confirm) {
    const c = ctx.confirm
    if (rec.intent === 'yes') { await patchContext({ confirm: undefined }); return exec(c.action, c.params, { confirmed: true, source }) }
    await patchContext({ confirm: undefined })
    { const r = await reviseConfirm(c, text, now, exec, source); if (r) return r }
    if (rec.intent === 'no') return say('Okay — I did not do that.')
  }
  // 2. pending offer ("Turn on web search?")
  if (ctx.offer) {
    const o = ctx.offer
    // "seri add pannu", "do it", "add them" agree to what was just offered
    if (rec.intent === 'yes' || /^(?:(?:yes|ok|okay|sure|seri|sari|aama|haan)[, ]*)?(?:(?:add|do) (?:it|them|that)|(?:add )?pannu(?:nga)?)[.!]?$|^(?:seri|sari|aama)[.!]?$/i.test(text)) {
      await patchContext({ offer: undefined })
      if (o.action === 'enableWebSearch') { await useApp.getState().patchSettings({ agentWebSearch: true }); const w = o.params as { query: string; visual?: string }; return (w.visual ? await visualFlow(w.visual, await loadContext()) : null) ?? doSearch(w.query) }
      return exec(o.action, o.params, { source })
    }
    await patchContext({ offer: undefined })
    if (rec.intent === 'no' && o.otherwise) return exec(o.otherwise.action, o.otherwise.params, { source })
    if (rec.intent === 'no') return say(o.action === 'enableWebSearch' ? 'No problem — I will stay offline.' : 'Okay — I did not do that.')
  }
  { const c = !ctx.frame && !ctx.pickSong && !opts.files?.length ? parseDrive(text, useDrive.getState().active) : null; if (c) return exec(c.action, c.params, { source }) }
  { const c = !ctx.frame && !ctx.pickSong && !opts.files?.length ? await nutritionAsk(text) : null; if (c) return exec(c.action, c.params, { source }) }
  // a photo sent with words about eating goes to the meal check, where nothing is saved or sent before the person agrees
  if (opts.files?.length === 1 && useFiles.getState().files.find((f) => f.id === opts.files![0])?.mime.startsWith('image/') && /\b(?:log|track|calories?|nutrition|protein|(?:my|this) (?:meal|food|plate|breakfast|lunch|dinner|snack)|i (?:ate|had)|saap+t+en|sapten)\b|சாப்பிட்டேன்|உணவு/i.test(text)) return exec('analyseFoodPhoto', { file: opts.files[0] }, { source })
  { const c = !ctx.frame && !ctx.pickSong && !opts.files?.length ? parseVideoToCloud(text) : null; if (c) return exec(c.action, c.params, { source }) }
  { const c = !ctx.frame && !ctx.pickSong ? parseCloud(text, opts.files) : null; if (c) return exec(c.action, c.params, { source }) }
  // files sent with this message always decide what it is about
  if (opts.files?.length) { const r = await docFlow(text, ctx, (a, p) => exec(a, p, { source }), opts.files); if (r) return r }
  // Action Commands: the person's own trigger phrases for any action; the rest of the sentence is its details
  if (!opts.noCommands && !ctx.frame && !ctx.pickSong) {
    const c = await commandFlow(text, now, source, { exec: (a, p, o) => exec(a, p, o), say: (t) => handleMessage(t, { ...opts, noCommands: true }) })
    if (c) return c
  }
  // things a picture explains better than words: how-to steps, diagrams, comparisons, what something looks like
  if (!opts.files?.length && !opts.single && !ctx.frame && !ctx.pickSong && !ctx.pageAsk && !ctx.guidanceAsk && !ctx.docs?.need && !ctx.docs?.choose) { const v = await visualFlow(text, await loadContext()); if (v) return v; if (aboutElsewhere(text)) return (await tryLlm(text, now, source, 'The question is about another program or device, not about Hobbay.')) ?? doSearch(text) }
  // messages that lean on what was said: "is it free?", "explain the second one", "make it simpler"
  if (!opts.files?.length && !opts.single && !ctx.frame && !ctx.pickSong && !ctx.pageAsk && !ctx.guidanceAsk && !ctx.docs?.need && !ctx.docs?.choose) {
    const r = await talkFlow(text, await loadContext(), { llm: (t, hint) => tryLlm(t, now, source, hint), search: doSearch, messages: conversationMessages, again: (t, files) => understand(t, { ...opts, files }), command: (t) => !!parseApp(t) || !!parseMoney(t, moneyContext()) || !['unknown', 'explain', 'web_search', 'smalltalk'].includes(recognize(t, now, {}).intent) })
    if (r) return r
  } else if (!opts.files?.length && ctx.docs?.need && RETRY.test(text) && ctx.talk?.question) return understand(ctx.talk.question, { ...opts, files: ctx.talk.sent })
  // files in this chat, documents made from them, and files of earlier chats
  if (!ctx.frame && !ctx.pickSong && !ctx.pageAsk && !opts.single) { const r = await docFlow(text, await loadContext(), (a, p) => exec(a, p, { source })); if (r) return r }
  // Bobo Control: operate Hobbay on screen (only when it is switched on in Settings), plus stop / pause / chess-playing commands
  if (!ctx.frame && !ctx.pickSong) { const c = await controlFlow(text, now); if (c) return { text: c.text, source: 'app', ok: c.ok, chips: c.chips } }
  // "where is the theme option here", "what is this page": answered from the screen, before any rule that acts on keywords
  if (ctx.frame?.asking !== 'title' && !ctx.pageAsk) { const r = await screenFlow(text, page); if (r) return r }
  // Budgets: "create a budget for 5000", "add a Food category", "add a hotel expense", "Ann paid 500", "who owes me", "how much did we spend on food". Reads the stored budgets only.
  if (!ctx.frame && !ctx.pickSong && !ctx.guidanceAsk) {
    if (!useBudgets.getState().loaded) await useBudgets.getState().load().catch(() => undefined)
    const bs = useBudgets.getState(), people = (title?: string) => bs.members.filter((m) => !m.removedAt && bs.budgets.find((b) => b.id === m.budgetId && !b.archivedAt && (!title || b.title === title))).map((m) => m.name)
    // a question Bobo asked while recording an expense ("How much was it?", "Who paid?") is answered here
    const open = bs.budgets.filter((b) => !b.archivedAt && b.kind !== 'personal')
    const money = moneyContext()
    const pend = getPendingExpense(), said = parseMoney(text, money)
    if (pend) {
      const { ask, at: _at, ...known } = pend, go = (more: object) => { clearPendingExpense(); return exec('addBudgetExpense', { ...known, ...more }, { source }) }
      if (/^(?:no|cancel|never ?mind|stop|forget it)\b/i.test(text)) { clearPendingExpense(); return say('Okay, I did not add that expense.') }
      if (ask === 'amount') { const v = parseExpenseReply(text, 'amount', people(pend.budget)); if (v) return go({ amount: v.amount }) }
      else if (ask === 'name') { const v = /^(?:it was |for |on |the )*([\p{L}][\p{L}\d &'-]{1,40})$/iu.exec(text.trim()); if (v && !said) return go({ name: v[1].replace(/^./, (c) => c.toUpperCase()) }) }
      else { const v = readWho(text, money, { payer: ask !== 'share', share: ask !== 'payer' }, pend.budget) ?? (ask !== 'share' ? parseExpenseReply(text, 'payer', people(pend.budget)) : null); if (v && (!said || said.kind !== 'expense')) return go(v) }
    }
    if (said) {
      clearPendingExpense(); const which = (t: Parameters<typeof resolveExpense>[0], budget?: string) => resolveExpense(t, budget)
      switch (said.kind) {
        case 'create': return exec('createBudget', { title: said.title, total: said.total, currency: said.currency, purpose: said.purpose, members: said.members }, { source })
        case 'expense': { const { kind: _k, ...e } = said; return exec('addBudgetExpense', e, { source }) }
        case 'again': { const held = heldRepeat(); return held && !said.amount ? exec('addBudgetExpense', { ...held, again: true }, { source }) : exec('repeatBudgetExpense', { amount: said.amount, name: said.name }, { source }) }
        case 'edit': { const w = which(said.target); return 'error' in w ? say(w.error.message) : exec('updateBudgetExpense', { expense: w.row.id, amount: said.amount, category: said.category }, { source }) }
        case 'move': { const w = which(said.target); return 'error' in w ? say(w.error.message) : exec('moveBudgetExpense', { expense: w.row.id, to: said.to }, { source }) }
        case 'remove': { if (said.duplicate) { const ids = duplicateIds(said.budget); return ids.length ? exec('deleteBudgetExpense', { expenses: ids.slice(0, 20) }, { source }) : say('I don’t see any duplicates. Two expenses count as copies when the day, name, amount, payer and people are all the same.') } const w = which(said.target, said.budget); return 'error' in w ? say(w.error.message) : exec('deleteBudgetExpense', { expenses: [w.row.id] }, { source }) }
        case 'settle': return exec('recordBudgetSettlement', { from: said.from, to: said.to, amount: said.amount, budget: said.budget }, { source })
        case 'ask': return exec(open.length ? 'getBudgetStatus' : 'getMoneySummary', open.length ? { what: said.what, person: said.person, range: said.range, budget: said.budget } : { what: 'spent', range: said.range }, { source })
        case 'entry': return exec('addMoneyEntry', { kind: said.entry, amount: said.amount, name: said.name, person: said.person }, { source })
        case 'loanBack': return exec('addMoneyEntry', { kind: said.toMe ? 'got-back' : 'paid-back', amount: said.amount, person: said.person }, { source })
        case 'limit': return exec('setSpendingLimit', { amount: said.amount, category: said.category }, { source })
        case 'mine': return exec('getMoneySummary', { what: said.what, range: said.range, category: said.category }, { source })
        case 'stranger': return say(`I don’t know ${said.name} yet, so I didn’t record anything. ${open.length ? `Say “add ${said.name} to the ${open[0].title}”` : `Say “create a group for ${said.name} and me”`}, then tell me again.`)
      }
    }
    const n = parseBudget(plain(text, money) ?? text, { budgets: open.map((b) => ({ title: b.title, people: bs.members.filter((m) => m.budgetId === b.id && !m.removedAt).map((m) => m.name) })) })
    if (n) { clearPendingExpense(); switch (n.kind) {
      case 'create': return exec('createBudget', { title: n.title, total: n.total, currency: n.currency, purpose: n.purpose, members: n.members }, { source })
      case 'addPerson': return exec('addBudgetParticipant', { name: n.name, budget: n.budget }, { source })
      case 'setSelf': return exec('setBudgetSelf', { person: n.person, budget: n.budget }, { source })
      case 'addCategory': return exec('addBudgetCategory', { name: n.name, planned: n.planned, budget: n.budget }, { source })
      case 'pay': return exec('recordBudgetPayment', { person: n.person, amount: n.amount, budget: n.budget }, { source })
      case 'settle': return exec('recordBudgetSettlement', { from: n.from, to: n.to, amount: n.amount, budget: n.budget }, { source })
      case 'expense': return exec('addBudgetExpense', { name: n.name, amount: n.amount, items: n.items, category: n.category, paidBy: n.paidBy, split: n.split, budget: n.budget }, { source })
      case 'items': return exec('addBudgetExpenseItems', { expense: n.expense, items: n.items, budget: n.budget }, { source })
      case 'status': return exec('getBudgetStatus', { what: n.what, category: n.category, person: n.person, budget: n.budget }, { source })
    } }
  }
  // conversation: small talk, how-to questions, questions about what is saved, "don't …"
  if (!ctx.frame && !ctx.pickSong && !ctx.guidanceAsk) {
    const r = await chatFlow(text, now, ctx, { exec, search: doSearch, help: HELP, source }); if (r) return r
    // "ok thanks", "okay what can you do": the okay is only a lead-in, not a yes
    const rest = /^(?:ok(?:ay)?|hey bobo|bobo)[,.!\s]+((?:thanks|thank you|bye|what|how|who|show|tell)\b.*)$/i.exec(text)?.[1]
    if (rest) return understand(rest, opts)
  }
  // automations: commands, draft follow-ups, and goals that start with "when / if / after / every time"
  // NeuroQuest: "start brain training", "play the memory game", "show my brain game progress", "continue my last challenge"
  if (!ctx.frame && !ctx.pickSong) {
    const sv = /continue|resume|pick up|carry on/i.test(text) ? await getSave('neuroquest').catch(() => undefined) : undefined
    const n = parseNeuro(text, sv?.status === 'active')
    if (n) return n.kind === 'progress' ? exec('showNeuroQuestProgress', {}, { source }) : n.kind === 'continue' ? exec('continueNeuroQuest', {}, { source }) : exec('startNeuroQuest', { mode: n.mode, level: n.level, timed: n.timed, daily: n.daily }, { source })
  }
  if (ctx.frame?.asking !== 'title') {
    let r = await automationFlow(text, now, source, exec)
    if (!r && preprocessor && /^(?:when(?:ever)?|if i|after i|once i|each time|every time)\b/i.test(text) && ['ready', 'ask'].includes(parseWorkflow(text, now).status)) r = await preprocessor(text, now, { source })
    // "every Sunday … play my music" is about Sundays, not about now: no rule further down may start it at once
    if (!r && preprocessor && !ctx.frame && /^every (?:day|morning|evening|night|week|weekday|weekend|month|(?:mon|tues|wednes|thurs|fri|satur|sun)day)s?\b/i.test(text) && /\b(?:play|open)\b/i.test(text) && parseWorkflow(text, now).status !== 'none') r = await preprocessor(text, now, { source })
    if (r) { if (ctx.frame || ctx.pickSong) await patchContext({ frame: undefined, pickSong: undefined }); return r }
  }
  // "optimize now", "fix the first one": the app audit and its checklist
  if (ctx.frame?.asking !== 'title' && !ctx.guidanceAsk) { const r = await auditFlow(text); if (r) { if (ctx.frame || ctx.pickSong) await patchContext({ frame: undefined, pickSong: undefined }); return r } }
  // "try again", "continue", "open it", "add this to my notes": about what came before
  { const r = await followUp(text, source, exec); if (r) return r }
  // remembered so a failure can be retried (a bare follow-up keeps the original words)
  asked = text
  // "add APT to this playlist", "mark this as completed": about what is on screen
  { const r = await pageFlow(text, page, source, exec); if (r) { if (ctx.frame || ctx.pickSong) await patchContext({ frame: undefined, pickSong: undefined }); return r } }
  // film and composer playlists, and follow-ups about the one being discussed
  { const r = await playlistFlow(text, source, exec); if (r) { if (ctx.frame || ctx.pickSong) await patchContext({ frame: undefined, pickSong: undefined }); return r } }
  // what you say about yourself, questions about it, and the movie chat
  { const r = await personalFlow(text, source, exec); if (r) return r }
  // several commands in one message, at least one of them app control: run each in order
  if (!opts.single && text.split(CLAUSE_SPLIT).length > 1 && text.split(CLAUSE_SPLIT).some((p) => parseApp(p.trim()))) { const c = await compound(text, opts, now); if (c) return c }
  if (asksStreaming(text)) return exec('getStreamingStatus', {}, { source })
  { const v = parseStreaming(text); if (v) { if (ctx.frame || ctx.pickSong) await patchContext({ frame: undefined, pickSong: undefined }); return exec(v.action, v.params, { source }) } }
  // "turn on auto fetch", "disable sounds": settings changed by asking
  { const c = await settingsCommand(text); if (c) { if (ctx.frame || ctx.pickSong) await patchContext({ frame: undefined, pickSong: undefined }); return say(c.text, { ok: c.ok }) } }
  // app control: open a screen, go back, theme, plugin status
  { const a = parseApp(text); if (a) { if (ctx.frame || ctx.pickSong) await patchContext({ frame: undefined, pickSong: undefined }); return runApp(a, source, exec) } }
  // A clearly different request (mail, music, automation) must not be swallowed by a half-finished "what time?" question.
  if (ctx.frame && ctx.frame.asking !== 'title' && (pluginRoute(text) || parseDj(text) || parsePlayName(text) || parseSchedule(text) || /\b(mail|email|explain pannu)\b/i.test(text))) { await patchContext({ frame: undefined }); delete ctx.frame }
  // 3. slot filling
  if (ctx.frame) {
    const r = await continueFrame(ctx.frame, lang !== 'en' ? said : text, rec, now, source)
    if (r) return r
  }
  // 3a. waiting for the answer to "which song?"
  if (ctx.pickSong) {
    const r = await answerSongChoice(ctx.pickSong, text, rec.intent, now, source)
    if (r) return r
  }
  // 3a'''. DJ / queue / sleep-timer requests (English, Tamil, Thanglish) run through the verified music actions
  if (!opts.single) { const r = (await pluginFlow(text, source, exec)) ?? (await musicFlow(text, source, exec)); if (r) return r }
  { const r = await imageFlow(text, source, exec, say); if (r) return r }
  { const p = parseIntegration(text); if (p) return exec(p.write ? 'writePlugin' : 'readPlugin', { plugin: p.plugin, op: p.op, input: p.input }, { source }) }
  // follow-ups on earlier results, capability questions, theme schedules and songs by name
  { const r = await followFlow(text, source, exec); if (r) return r }
  // 3a''. Thanglish / Tamil requests: understood, then run through the same validated actions
  if ((lang !== 'en' || /^(remember that|note down that|forget)\b/i.test(text)) && !opts.single) { const r = await thanglishFlow(text, now, source, { exec, again: (t) => handleMessage(t, { ...opts, single: true }) }); if (r) return r }
  // 3a'. compound request: "start a 25 minute focus session and play my focus playlist" — run each clause in order, keep what succeeded
  if (!opts.single && rec.intent !== 'plan_day') { const c = await compound(text, opts, now); if (c) return c }
  // 3b. music
  { const mc = parseMusic(text, now, { chessActive: chessActive() })
    if (mc) {
      if (mc.action === '__askSong') return askWhichSong()
      if (mc.action === '__invalid') return say(String(mc.params.error), { ok: false })
      if (mc.action === '__needUrl') return say('Paste the song link in your message (for example “add https://…”) and I’ll fetch the name for you, or use Add link in the Music screen.', { chips: chipsFor('Open music') })
      const r = await exec(mc.action, mc.params, { source })
      if (r.ok && mc.action === 'playMusic') r.chips = chipsFor('Pause music', 'Next song', 'Add this song to my favourites')
      if (!r.ok && mc.action === 'playMusic' && mc.params.mode === 'search') r.chips = chipsFor('Play all my music', 'Play a song')
      return r
    } }
  // 3c. day planning (reads the real tasks and calendar; saves only after you confirm)
  if (rec.intent === 'plan_day') return planDayReply(text, now)
  // 3d. arithmetic
  { const c = tryCalc(text); if (c) return say(`${c.expr.replace(/\*/g, '×').replace(/\//g, '÷')} = ${c.text}`, { chips: chipsFor('Show my tasks', 'Tell me a joke') }) }
  // 4. automations / compound requests
  if (preprocessor) { const r = await preprocessor(text, now, { source }); if (r) return r }

  if (lang !== 'en' && rec.intent === 'unknown') {
    const llm = await tryLlm(text, now, source); if (llm) return llm
    const rl = replyLang(lang, useApp.getState().settings.replyLang)
    return say(T(rl, useApp.getState().settings.replyStyle, 'notUnderstood'), { ok: false, chips: chipsFor('Show my tasks', 'Help') })
  }
  const e = rec.entities
  switch (rec.intent) {
    // ---- personal
    case 'create_reminder': return schedule('reminder', e.title ?? (e.when?.time && e.when.date ? 'Reminder' : undefined), e.when ?? { consumed: [] }, now, source)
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
    case 'explain': return explain(e.topic ?? text, text, now)
    case 'web_search': return doSearch(e.query ?? text)

    // ---- small talk
    case 'help': return say(HELP, { chips: chipsFor('Show my tasks', 'Let’s play chess', 'Open Sudoku') })
    case 'greeting': return say(greeting(now), { chips: chipsFor('Show my tasks', 'Let’s play chess', 'What can you do?') })
    case 'smalltalk': return smallTalkReply(e.talk, now)
    case 'thanks': return say(pick(['You’re welcome! 😊', 'Anytime!', 'Happy to help!', 'No problem at all.']))
    case 'yes': return say('Yes to what? Tell me what you’d like me to do.')
    case 'no': return say('Okay.')
    default: {
      // With a provider switched on it answers anything the app commands above didn't claim; without one (or offline) the on-device answers do.
      const llm = await tryLlm(text, now, source); if (llm?.ok) return llm
      const k = lookup(text)
      if (k) return knowledgeReply(k)
      const r = await exec('searchApplication', { query: text }, { source })
      if (r.cards?.length) return r
      if (llm) return llm
      if (looksLikeQuestion(text)) return explainMiss(text)
      // it is kept with this conversation, so it can be asked about later
      if (factsIn(text).length && !opts.single) return say('Okay, noted for this chat. You can ask me about it here later. To have me remember it everywhere, say “remember that …”.')
      const t = (await loadContext()).talk; const made = t?.acted && t.topic?.by === 'files' ? t.topic.title : undefined
      if (made) return say(`I’m not sure what to change in ${made}. You can ask for another colour, a new title, another format${/\.(?:xlsx|csv)$/.test(made) ? '' : ', a new section or a shorter version'}, or tell me exactly what should be different.`, { topic: t!.topic, acted: true, chips: chipsFor('Another colour', 'Change the title') })
      return say(`I didn’t quite get “${text.length > 60 ? `${text.slice(0, 60)}…` : text}”. Try things like “remind me to call Sam tomorrow at 10 AM”, “play my music”, “open Sudoku” or just chat — ask me for a joke or the time.`, { chips: chipsFor('What can you do?', 'Show my tasks') })
    }
  }
}

const looksLikeQuestion = (t: string) => /^(how|what|why|when|where|who|which|can|could|is|are|do|does|did|should|would|explain|tell me|teach|define|describe|give me|suggest)\b/i.test(t.trim()) || t.trim().endsWith('?')
const cleanTopic = (t: string) => t.replace(/\b(works?|working|step by step|please|for me|to me|in simple terms|simply|briefly)\b/gi, ' ').replace(/^(how|what|why|who|where|when)\s+(does|do|is|are|was|were|can|did)\s+/i, '').replace(/\s+/g, ' ').trim() || t

async function knowledgeReply(k: { title: string; text: string; follow?: string[] }): Promise<Reply> {
  await patchContext({ lastTopic: k.title })
  return { topic: { title: k.title, by: 'knowledge' }, aspect: 'what', text: k.text, source: 'knowledge', ok: true, chips: k.follow, cards: [{ kind: 'knowledge', title: k.title, lines: ['Offline knowledge'] }] }
}

/** The page, for the AI provider: names of your own things only when you allow it to see your data. Never ids. */
const pageForProvider = (p: PageContext) => `${currentPath()}${p.entityType ? ` (viewing a ${p.entityType}${useApp.getState().settings.agentShareData && p.entityName ? ` called “${p.entityName.slice(0, 60)}”` : ''})` : ''}`

/** Optional AI provider: answers in words and may request tools — each one still validated, run and verified by the app. */
async function tryLlm(text: string, now: Date, source: 'chat' | 'voice', /** Set when the message continues the conversation: what it refers to. No app tools are offered then. */ hint?: string): Promise<Reply | null> {
  if (!llmEnabled()) return null
  const c = await buildContext(useFiles.getState().conversationId, text)
  const r = await llmAssist(text, now, pageForProvider(pageContext()), undefined, { history: c.history, about: [c.about, hint].filter(Boolean).join('\n'), plain: hint !== undefined, small: c.small })
  // A configured provider that fails is reported, not hidden; being offline falls back to the on-device answers.
  if (r.kind === 'unavailable') return r.failed ? { text: r.message, source: 'online', ok: false, chips: chipsFor('Open settings') } : null
  if (r.confirm) await patchContext({ confirm: { action: r.confirm.action, params: r.confirm.params, text: r.confirm.text } })
  void source
  return { engine: 'provider', drew: c.sent.length ? c.sent : undefined, usage: r.usage, model: r.model, text: r.text + (r.confirm ? '\n\nReply “yes” to confirm or “no” to cancel.' : ''), source: 'online', ok: r.steps.every((s) => s.outcome.status === 'ok' || s.outcome.status === 'needs_confirmation'), pendingConfirm: !!r.confirm, chips: r.confirm ? chipsFor('Yes, do it', 'No, cancel') : undefined }
}

/** A question the offline knowledge doesn't cover: AI provider if enabled, else (with consent) a web lookup, else an honest "I don't know". */
async function explainMiss(text: string, now: Date = new Date()): Promise<Reply> {
  const llm = await tryLlm(text, now, 'chat'); if (llm) return llm
  return doSearch(cleanTopic(text.replace(/[?!.]+$/, '')))
}

async function planDayReply(text: string, now: Date): Promise<Reply> {
  const plan = buildPlan(text, now)
  const body = describePlan(plan)
  if (!plan.blocks.length && !plan.reminder) return say(body, { chips: chipsFor('Show my tasks', 'Add a task') })
  await patchContext({ offer: { action: 'applyDayPlan', params: { blocks: plan.blocks, reminder: plan.reminder }, text: 'Add this plan to your calendar' } })
  return say(`${body}\n\nShall I add these to your calendar${plan.reminder ? ' and set the reminder' : ''}?`, { chips: chipsFor('Yes, add them', 'No thanks') })
}

async function explain(topic: string, full: string, now: Date): Promise<Reply> {
  const llm = await tryLlm(full, now, 'chat'); if (llm?.ok) return llm
  const k = lookup(topic) ?? lookup(full)
  if (k) return knowledgeReply(k)
  if (llm) return llm
  return doSearch(cleanTopic(topic))      // asks for consent first, or searches if already allowed
}

/** "who is this" / "when was he born" are about the last thing that was looked up, not about the word "this". null = no idea who. */
export function resolveTopic(query: string, last?: string): string | null {
  const bare = query.trim().replace(/[?!.\s]+$/, '').replace(/^(?:(?:who|what|where)(?:['’]?s| is| are| was| were)|tell me (?:more )?about|more about)\s+/i, '')
  const pointing = /^(?:this|that|it|he|she|him|her|they|them)(?: (?:person|man|woman|guy|lady|one|place))?$/i.test(bare)
    || (/\b(?:he|she|him|her|his)\b/i.test(bare) && bare.split(/\s+/).length <= 6)
  if (!pointing) return query
  return last || null
}

async function doSearch(asked: string): Promise<Reply> {
  const query = resolveTopic(asked, (await loadContext()).lastTopic)
  if (!query) return say('Who or what do you mean? Tell me the name and I’ll look it up.')
  const s = useApp.getState().settings
  if (!s.agentWebSearch) {
    await patchContext({ offer: { action: 'enableWebSearch', params: { query }, text: 'Allow web search' } })
    return say(`I can search Wikipedia for “${query}”, but that needs the internet. Only the search words would be sent — never your notes or tasks. Allow web search?`, { chips: chipsFor('Yes, allow', 'No thanks') })
  }
  const r = await webSearch(query)
  if (!r.ok) return say(r.message, { ok: false })
  await patchContext({ lastTopic: r.title })
  return { topic: { title: r.title, by: 'web' }, aspect: 'what', text: `${r.text}\n\nSource: ${r.source} — ${r.url}`, source: 'online', ok: true, cards: [{ kind: 'web', title: r.title, link: r.url, image: r.image, lines: [...(r.description ? [r.description] : []), `Source: ${r.source}`] }] }
}

