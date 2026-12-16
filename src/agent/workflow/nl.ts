import type { WorkflowStep, WorkflowTrigger } from '@/db/types'
import { correctText } from '../nlp/fuzzy'
import { LANGS } from '@/music/mood'
import { findMinutes, stripWhen } from '../nlp/intents'
import { mergeWhen, parseWhen, resolveWhen, type ParsedWhen } from '../nlp/dates'

export interface Draft { name: string; description: string; trigger: WorkflowTrigger; steps: WorkflowStep[]; immediate: boolean }
export type NlResult =
  | { status: 'none' }
  | { status: 'ask'; missing: 'time' | 'ampm' | 'date'; when: ParsedWhen; what: string }
  | { status: 'error'; message: string }
  | { status: 'ready'; draft: Draft }

const DAYS: Record<string, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 }
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const pad = (n: number) => String(n).padStart(2, '0')

/** "8" + morning → 08:00, "8" + evening → 20:00. Never guesses when there is no clue. */
function clock(w: ParsedWhen): { time?: string; missing?: 'time' | 'ampm' } {
  if (w.time) return { time: w.time }
  if (w.ambiguousHour !== undefined) {
    const h = w.ambiguousHour
    if (w.partOfDay === 'morning') return { time: `${pad(h % 12)}:00` }
    if (w.partOfDay === 'afternoon' || w.partOfDay === 'evening' || w.partOfDay === 'night') return { time: `${pad(h < 12 ? h + 12 : h)}:00` }
    return { missing: 'ampm' }
  }
  return { missing: 'time' }
}

type Ctx = { hasPayload: boolean; hasWait: boolean; now: Date; when?: ParsedWhen; immediate: boolean; prevId?: string; nextId?: string }
interface Mapped { step: Omit<WorkflowStep, 'id' | 'dependsOn'>; /** Steps that follow it, for a goal that needs more than one action. */ more?: Omit<WorkflowStep, 'id' | 'dependsOn'>[]; ask?: { missing: 'time' | 'ampm' | 'date'; when: ParsedWhen; what: string }; awaitsFinish?: boolean }

const say = (text: string, label: string) => ({ action: 'postAssistantMessage', params: { text }, label })

/** Goals about routines, progress and deadlines. */
function mapGoal(t: string, ctx: Ctx): Mapped | null {
  if (/\bremind me\b.*\bbefore\b.*\b(deadline|due|it)\b|\bbefore (its|the) deadline\b/.test(t)) {
    if (!ctx.hasPayload) return null
    const lead = findMinutes(t) ?? 60
    return { step: { action: 'remindBeforeTaskDue', params: { taskId: '{{payload.id}}', leadMinutes: lead }, label: `Remind you ${lead} minutes before its deadline` } }
  }
  if (/\bresched/.test(t)) return { step: { action: 'askToReschedule', params: ctx.hasPayload ? { id: '{{payload.id}}' } : {}, label: 'Ask whether to reschedule it' } }
  if (/\b(follow|help me with|keep up with)\b.*\broutine\b/.test(t)) return {
    step: say('Time for your routine. Here is today’s plan.', 'Remind you it is routine time'),
    more: [{ action: 'getDailyRoutines', params: {}, label: 'Show today’s routines' }, { action: 'askToReschedule', params: {}, delayMin: 120, when: { source: 'state', ref: 'routines.remaining', op: 'gt', value: 0 }, label: 'If routines are still open 2 hours later, ask to reschedule' }],
  }
  if (/\b(weekly|week'?s?)\b.*\bprogress\b|\bprogress\b.*\b(week|weekly)\b/.test(t)) return { step: { action: 'getWeeklyProgress', params: {}, label: 'Work out this week’s progress' } }
  if (/\b(prepare|write|make)\b.*\b(summary|report)\b/.test(t)) return ctx.prevId
    ? { step: { action: 'createNote', params: { title: 'Summary {{clock.today}}', body: `{{steps.${ctx.prevId}.message}}` }, label: 'Save the summary as a note' } }
    : { step: { action: 'showWeeklyReport', params: {}, label: 'Show the weekly report' } }
  if (/\breview\b.*\b(my |the )?day\b/.test(t)) return { step: say('Time to review your day. What went well, and what will you do differently tomorrow?', 'Ask you to review your day'), more: [{ action: 'showDailySummary', params: {}, label: 'Show tasks, reminders and schedule' }] }
  if (/\bcongratulate\b/.test(t)) return { step: say('Well done — you did it! 🎉', 'Congratulate you') }
  if (/\b(update|check|record|show)\b.*\bprogress\b/.test(t)) return { step: { action: 'getDailyProgress', params: {}, label: 'Update you on today’s progress' } }
  if (/\b(show|list|display)\b.*\broutines?\b/.test(t)) return { step: { action: 'getDailyRoutines', params: {}, label: 'Show today’s routines' } }
  return null
}

function mapClause(c: string, ctx: Ctx): Mapped | null {
  const t = c.trim()
  if (/\bapi\b.*\b(limits?|usage|quota|calls?|credits?|report)\b|\b(limits?|usage|quota|report)\b.*\bapi\b/.test(t)) {
    const days = /\b(daily|today)\b/.test(t) ? 1 : /\bmonth(ly)?\b/.test(t) ? 31 : 7
    return { step: { action: 'getApiUsageReport', params: { days }, label: 'Work out your API usage' }, more: [say(`{{steps.${ctx.nextId}.message}}`, 'Send you the report')] }
  }
  const music = /\bplay\s+(?:me\s+)?(?:some\s+|my\s+)?(.*?)\s*\b(?:songs?|music|padal(?:gal)?|paattu|pattu)\b/.exec(t)
  if (music) {
    const what = music[1].trim()
    const language = LANGS.find((l) => l === what)
    if (language) return { step: { action: 'generateMusicQueue', params: { mode: 'surprise', language }, label: `Play ${cap(language)} songs` } }
    return { step: what ? { action: 'playMusic', params: { mode: 'search', query: what }, label: `Play ${what} songs` } : { action: 'playMusic', params: { mode: 'all' }, label: 'Play your music' } }
  }
  const goal = mapGoal(t, ctx); if (goal) return goal
  if (/\banaly[sz]e\b/.test(t) && !/\b(progress|week|tasks?|routines?|habits?|day)\b/.test(t)) return { step: { action: 'analyseChessGame', params: ctx.hasPayload ? { gameId: '{{payload.gameId}}' } : {}, label: 'Analyse the game for mistakes' } }
  if (/\b(remind me|reminder)\b/.test(t)) {
    const m = /(?:remind me|reminder)\s*(?:to|about|that|for)?\s*(.*)$/.exec(t)
    const w = mergeWhen(ctx.when, parseWhen(t, ctx.now))
    const title = cap(stripWhen(m?.[1] ?? '', w).replace(/^(to|about|that|for)\s+/, '')) || 'Practise'
    const clk = clock(w)
    // a recurring or triggered reminder with no time of its own rings when the automation runs
    if (!ctx.immediate && !w.time && w.ambiguousHour === undefined && !w.date && !w.partOfDay && w.offsetMs === undefined) return { step: { action: 'createReminder', params: { title, at: '{{clock.iso}}' }, label: `Remind you to ${title.toLowerCase()}` } }
    if (clk.missing) return { step: { action: 'createReminder', params: {}, label: '' }, ask: { missing: clk.missing, when: w, what: 'reminder' } }
    let at: unknown
    if (ctx.immediate) { const r = resolveWhen({ ...w, time: clk.time }, ctx.now); if (!r.at) return { step: { action: 'createReminder', params: {}, label: '' }, ask: { missing: 'time', when: w, what: 'reminder' } }; at = r.at.getTime() }
    else at = `{{clock.${w.date && w.date !== parseWhen('today', ctx.now).date ? 'tomorrow' : 'today'}}}T${clk.time}:00`
    return { step: { action: 'createReminder', params: { title, at }, label: `Remind you to ${title.toLowerCase()}` } }
  }
  if (/\b(create|add|make|set up)\b.*\btask\b/.test(t)) {
    const m = /\btask\s*(?:to|for|called|named|about|:)\s*(.+)$/.exec(t); const w = mergeWhen(ctx.when, parseWhen(t, ctx.now))
    const title = cap(m ? stripWhen(m[1], w) : /training/.test(t) ? (ctx.hasPayload ? 'Practise tactics from your last chess game' : 'Training practice') : 'Follow up')
    const due = w.date ? (ctx.immediate ? w.date : `{{clock.${w.date === parseWhen('today', ctx.now).date ? 'today' : 'tomorrow'}}}`) : undefined
    return { step: { action: 'createTask', params: { title, ...(due ? { due } : {}) }, label: `Add task “${title}”` } }
  }
  if (/\b(save|record|log|store|write down|note down)\b.*\b(result|score|outcome)\b/.test(t)) {
    const res = ctx.hasWait ? '{{steps.wait.data.result}}' : ctx.hasPayload ? '{{payload.result}}' : 'finished'
    return { step: { action: 'createNote', params: { title: `Chess result: ${res}`, body: ctx.hasWait ? 'Saved automatically after the game: {{steps.wait.data.result}} in {{steps.wait.data.moves}} moves.' : ctx.hasPayload ? 'Saved automatically: {{payload.result}} in {{payload.moves}} moves.' : '' }, label: 'Save the result as a note' } }
  }
  if (/\b(weekly)\b.*\b(report|summary)\b|\breport for the week\b/.test(t)) return { step: { action: 'showWeeklyReport', params: {}, label: 'Show the weekly report' } }
  if (/\b(summari[sz]e|recap)\b.*\b(complete[d]?|done|finish(ed)?)\b|\bcomplete[d]? tasks\b/.test(t)) return { step: { action: 'summarizeCompletedTasks', params: {}, label: 'Summarise completed tasks' } }
  if (/\b(show|display|give me|list|read)\b.*\b(tasks?|schedule|agenda|day|today|reminders|priorities|overview)\b/.test(t)) return { step: { action: 'showDailySummary', params: {}, label: 'Show tasks, reminders and schedule' } }
  if (/\b(suggest|recommend|offer)\b.*\b(game|training|puzzle)\b/.test(t)) return { step: { action: 'postAssistantMessage', params: { text: 'Time for a quick brain-training game? Open Games and pick one — 5 minutes is enough.' }, label: 'Suggest a brain-training game' } }
  if (/\b(increase|raise|boost|bump)\b.*\b(difficulty|level|strength)\b|\bmake (the )?(ai|it|engine) (harder|stronger)\b/.test(t)) return { step: { action: 'setChessDifficulty', params: { delta: 1 }, label: 'Raise the AI difficulty by one level' } }
  if (/\b(decrease|lower|reduce|drop)\b.*\b(difficulty|level|strength)\b|\bmake (the )?(ai|it|engine) (easier|weaker)\b/.test(t)) return { step: { action: 'setChessDifficulty', params: { delta: -1 }, label: 'Lower the AI difficulty by one level' } }
  if (/\b(play|start|open|launch|begin)\b.*\bchess\b/.test(t)) return { step: { action: 'startChessMatch', params: { color: 'w' }, label: 'Start a chess game' }, awaitsFinish: true }
  if (/\b(start|begin|run)\b.*\bfocus\b/.test(t)) return { step: { action: 'startFocusSession', params: { minutes: findMinutes(t) ?? 25 }, label: `Start a ${findMinutes(t) ?? 25}-minute focus session` } }
  if (/\b(open|start|play)\b.*\bsudoku\b/.test(t)) return { step: { action: 'startGame', params: { game: 'sudoku' }, label: 'Open Sudoku' } }
  if (/\b(notify|tell|message) me\b/.test(t)) return { step: { action: 'postAssistantMessage', params: { text: cap(t.replace(/^(notify|tell|message) me( that| to)?\s*/, '')) || 'Heads up!' }, label: 'Send you a message' } }
  return null
}

const VERBS = '(?:save|record|remind|create|add|show|analy[sz]e|open|start|play|increase|raise|lower|decrease|summari[sz]e|suggest|notify|tell|display|list|give|set|ask|congratulate|update|prepare|check)'
const SPLIT = new RegExp(`\\s*,\\s*(?:and\\s+)?(?=${VERBS}\\b)|\\s+and then\\s+|\\s+then\\s+|\\s+and\\s+(?=${VERBS}\\b)`)

const EVENT_PHRASES: [RegExp, string, Record<string, unknown> | undefined][] = [
  [/\b(finish|complete|did|do|done)\b.*\ball\b.*\broutines?\b|\ball\b.*\broutines?\b.*\b(done|completed?|finished)\b/, 'routine.all_completed', undefined],
  [/\b(miss|missed|skip)\b.*\broutines?\b|\broutines?\b.*\b(missed|skipped|not done)\b/, 'routine.missed', undefined],
  [/\b(finish|complete)\b.*\broutines?\b/, 'routine.completed', undefined],
  [/\b(break|miss|fail)\b.*\brules?\b|\brules?\b.*\b(broken|missed)\b/, 'rule.missed', undefined],
  [/\btasks?\b.*\boverdue\b|\boverdue\b.*\btasks?\b|\bmiss\b.*\bdeadline\b/, 'task.overdue', undefined],
  [/\b(add|create|make)\b.*\b(high[- ]?priority|urgent|important)\b.*\btasks?\b/, 'task.created', { priority: 'high' }],
  [/\b(add|create|make)\b.*\btasks?\b/, 'task.created', undefined],
  [/\breminders?\b.*\b(goes off|rings|fires|triggers)\b/, 'reminder.fired', undefined],
  [/\b(finish|complete|end|play|win|lose)\b.*\bchess( game| match)?\b|\bchess game (ends|finishes|is over)\b/, 'chess.finished', undefined],
  [/\b(finish|complete|end)\b.*\b(focus|pomodoro)\b/, 'focus.completed', undefined],
  [/\b(finish|complete|tick off)\b.*\btasks?\b/, 'task.completed', undefined],
  [/\b(finish|complete|end|win)\b.*\bgame\b/, 'game.completed', undefined],
  [/\b(create|add|save|write)\b.*\bnote\b/, 'note.created', undefined],
  [/\b(dismiss|clear|acknowledge)\b.*\breminder\b/, 'reminder.dismissed', undefined],
]
const EVENT_NAME: Record<string, string> = { 'chess.finished': 'When a chess game ends', 'focus.completed': 'When a focus session ends', 'task.completed': 'When a task is completed', 'game.completed': 'When a game is completed', 'note.created': 'When a note is created', 'reminder.dismissed': 'When a reminder is dismissed', 'task.created': 'When a task is added', 'task.overdue': 'When a task is overdue', 'reminder.fired': 'When a reminder goes off', 'routine.completed': 'When a routine is completed', 'routine.all_completed': 'When all routines are done', 'routine.missed': 'When a routine is missed', 'rule.missed': 'When a rule is missed' }

/** Tamil-script and Thanglish automation wording, put into the English the rules read. Plain English is left alone. */
const WORDS: [RegExp, string][] = [
  [/ஒவ்வொரு|\bovvoru\b|\bovoru\b/g, 'every'], [/தினமும்|\bdh?inamum\b|\bdaily-?um\b/g, 'every day'],
  [/ஞாயிறு|ஞாயிற்றுக்கிழமை|\bgnayiru\b|\bnyayiru\b/g, 'sunday'], [/திங்கள்|\bthingal\b/g, 'monday'], [/செவ்வாய்|\bsevvai\b/g, 'tuesday'], [/புதன்|\bbudhan\b/g, 'wednesday'], [/வியாழன்|\bviyazhan\b/g, 'thursday'], [/வெள்ளி|\bvelli\b/g, 'friday'], [/சனி|\bsani\b/g, 'saturday'],
  [/காலையில்|காலை|\bkaa?lai(?:la|yila|yil)?\b/g, 'morning'], [/மாலையில்|மாலை|\bmaalai(?:la|yil)?\b/g, 'evening'], [/இரவு|\bra+thiri(?:la)?\b/g, 'night'],
  [/(\d{1,2}(?::\d{2})?)\s*(?:மணிக்கு|manikk?u|mani\b)/g, 'at $1'],
  [/பிறகு|அப்புறம்|\bappuram\b|\bapparam\b|\bapram\b|\bpiragu\b/g, 'then'],
  [/தமிழ்\s*(?:பாடல்களை|பாடல்கள்|பாடல்|பாட்டு)/g, 'tamil songs'], [/பாடல்கள்|பாடல்|பாட்டு|\bpaa?ttu\b|\bpaadalgal\b/g, 'songs'],
  [/\b(tamil\s+)?songs\s+(?:podu(?:nga)?|play pannu(?:nga)?)\b|(tamil\s+)?songs\s*(?:ஐ\s*)?(?:போடு|ஒலிக்கவும்)/g, 'play $1$2songs'],
  [/(?:சதுரங்கம்|\bchess\b)\s*(?:விளையாடு|\bvilai?yaa?d[au](?:nga|lam)?\b|\baadu(?:vom)?\b)/g, 'play chess'],
  [/\s*(?:\bvenum\b|\bvendum\b|வேண்டும்)/g, ''],
]
export function plainEnglish(raw: string): string {
  let t = raw.toLowerCase()
  for (const [re, to] of WORDS) t = t.replace(re, to)
  // "every sunday morning at 6 …" is how the rules expect it
  return t === raw.toLowerCase() ? raw : t.replace(/\s+/g, ' ').trim()
}

export function parseWorkflow(raw: string, now: Date, opts: { when?: ParsedWhen; /** Keep parts that can't be done as steps to set up. */ lenient?: boolean } = {}): NlResult {
  const original = raw.trim()
  const t = correctText(plainEnglish(original)).replace(/[’‘]/g, "'").toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '')
  let trigger: WorkflowTrigger = { type: 'manual' }
  let rest = t; let name = ''
  let hasPayload = false; let immediate = true

  // ---- monthly: "every month on the 5th at 9 am …"
  const mon = /^(?:please )?(?:every month|monthly|each month)(?: on)?(?: the| day)? (\d{1,2})(?:st|nd|rd|th)?(?:\s*,)?\s*(?:at )?((?:\d{1,2})(?::\d{2})?\s*(?:am|pm)?|noon|midnight)?\b[,\s]*(.*)$/.exec(t)
  if (!mon && /^(?:please )?(?:every month|monthly|each month)\b/.test(t)) return { status: 'error', message: 'Which day of the month should it run? For example “Every month on the 1st at 9 AM, remind me to pay rent”.' }
  // ---- schedule: "every morning at 8 …", "daily at 7:30 …", "every Sunday evening …", "every weekday at 9 …"
  const sch = /^(?:please |can you |could you )?(?:every|each|daily|weekly)\s*(day|morning|evening|night|afternoon|weekdays?|weekends?|week|sunday|monday|tuesday|wednesday|thursday|friday|saturday)?\s*(?:(morning|evening|night|afternoon)\b[\s,]*)?(.*)$/.exec(t)
  if (mon && Number(mon[1]) >= 1 && Number(mon[1]) <= 31) {
    const w = mergeWhen(opts.when, parseWhen(mon[2] ? `at ${mon[2]}` : '', now)); const c = clock(w)
    if (c.missing) return { status: 'ask', missing: c.missing, when: { ...w, consumed: [] }, what: 'automation' }
    trigger = { type: 'monthly', day: Number(mon[1]), time: c.time! }; rest = mon[3]; immediate = false; name = `Monthly on day ${mon[1]}`
  } else if (sch && /^(?:please |can you |could you )?(?:every|each|daily|weekly)\b(?! time\b)/.test(t)) {
    const unit = sch[1] ?? (/^weekly/.test(t) ? 'week' : 'day'); const pod = sch[2] ?? (/^(morning|evening|night|afternoon)$/.test(unit) ? unit : undefined)
    let timeText = sch[3] ?? ''
    const extra: number[] = []
    for (let more: RegExpExecArray | null; unit in DAYS && (more = /^(?:and|,|&)\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b\s*/.exec(timeText));) { extra.push(DAYS[more[1]]); timeText = timeText.slice(more[0].length) }
    const m = /^(?:at |around |by )?((?:\d{1,2})(?::\d{2})?\s*(?:am|pm)?|noon|midnight)\b[,\s]*(.*)$/.exec(timeText.replace(/^,\s*/, ''))
    const w = mergeWhen(opts.when, parseWhen(`${pod ? `in the ${pod} ` : ''}${m ? `at ${m[1]}` : ''}`, now))
    const body = (m ? m[2] : timeText).replace(/^,\s*/, '').replace(/^(?:at\s+)/, '')
    const c = clock(w)
    if (c.missing) return { status: 'ask', missing: c.missing, when: { ...w, consumed: [] }, what: 'automation' }
    let days: number[] = []
    if (/^weekdays?$/.test(unit)) days = [1, 2, 3, 4, 5]; else if (/^weekends?$/.test(unit)) days = [0, 6]; else if (unit in DAYS) days = [DAYS[unit], ...extra].sort()
    else if (unit === 'week') return { status: 'error', message: 'Which day of the week should it run? For example “Every Sunday at 6 PM …”.' }
    trigger = { type: 'schedule', time: c.time!, days }; rest = body; immediate = false
    name = `${days.length === 1 ? cap(Object.keys(DAYS)[days[0]]) + 's' : days.length === 5 ? 'Weekdays' : days.length === 2 ? 'Weekends' : 'Daily'} ${c.time}`
  } else {
    // ---- conditional on a chess result: "if I win, …"
    const cond = /^if i (win|won|lose|lost|draw|drew)(?: (?:the |a |my )?(?:chess )?(?:game|match))?\s*,?\s*(?:then\s+)?(.*)$/.exec(t)
    if (cond) {
      const result = /^(win|won)/.test(cond[1]) ? 'win' : /^(lose|lost)/.test(cond[1]) ? 'loss' : 'draw'
      trigger = { type: 'event', event: 'chess.finished', filter: { result } }; rest = cond[2]; hasPayload = true; immediate = false; name = `If I ${result === 'win' ? 'win' : result === 'loss' ? 'lose' : 'draw'}`
    } else {
      // ---- event: "when I complete a chess game …", "after every focus session …"
      const ev = /^(?:when(?:ever)?|after|once|each time|every time|if)\s+(?:i\s+|a\s+|an\s+|my\s+|the\s+|every\s+)?(.*?)\s*,\s*(.*)$/.exec(t) ?? /^(?:when(?:ever)?|after|once|each time|every time)\s+(i\s+(?:finish|complete|end)\s+(?:a|an|my|the|every)?\s*[a-z ]+?)\s+(?=(?:analy[sz]e|create|add|save|show|remind|raise|increase|lower|decrease|notify|tell|suggest)\b)(.*)$/.exec(t)
      if (ev) {
        const phrase = ev[1]; const hit = EVENT_PHRASES.find(([re]) => re.test(phrase))
        // an "if …" that names nothing the app records is ordinary conversation
        if (!hit && /^if\b/.test(t)) return { status: 'none' }
        if (!hit) return { status: 'error', message: `I can react to tasks, routines, rules, reminders, focus sessions, notes and games — I don't know how to watch for “${phrase}”.` }
        trigger = { type: 'event', event: hit[1], filter: hit[2] }; rest = ev[2]; hasPayload = true; immediate = false; name = EVENT_NAME[hit[1]]
      }
    }
  }

  const clauses = rest.split(SPLIT).map((x) => x.trim()).filter(Boolean)
  const isAuto = trigger.type !== 'manual'
  // A plain request is only a workflow when it asks for ≥2 things.
  if (!isAuto && clauses.length < 2) return { status: 'none' }
  const unreadable = (c: string) => mapClause(c, { hasPayload, hasWait: false, now, when: opts.when, immediate }) === null
  if (!isAuto && (opts.lenient ? clauses.every(unreadable) : clauses.some(unreadable))) return { status: 'none' }

  const wantsWait = !isAuto && clauses.some((c) => /\b(save|record|log)\b.*\b(result|score|outcome)\b/.test(c))
  const steps: WorkflowStep[] = []
  let prev: string | undefined
  for (const c of clauses) {
    const mapped = mapClause(c, { hasPayload, hasWait: wantsWait, now, when: opts.when, immediate, prevId: prev, nextId: `s${steps.length + 1}` })
    if (!mapped && opts.lenient) {
      const id = `s${steps.length + 1}`
      steps.push({ id, dependsOn: prev ? [prev] : [], action: 'postAssistantMessage', params: { text: c }, label: `Set up: ${c}`.slice(0, 120), unresolved: c.slice(0, 300) })
      prev = id; continue
    }
    if (!mapped) return { status: 'error', message: `I couldn't turn “${c}” into something I'm allowed to do automatically. I can create notes, tasks and reminders, show progress and routine summaries, ask you to reschedule, start focus sessions and games, and send you messages.` }
    if (mapped.ask) return { status: 'ask', ...mapped.ask }
    const id = `s${steps.length + 1}`
    steps.push({ id: wantsWait && mapped.awaitsFinish ? 'play' : id, dependsOn: prev ? [prev] : [], ...mapped.step })
    prev = steps[steps.length - 1].id
    for (const extraStep of mapped.more ?? []) { const nid = `s${steps.length + 1}`; steps.push({ ...extraStep, id: nid, dependsOn: [prev!] }); prev = nid }
    if (wantsWait && mapped.awaitsFinish) {
      steps.push({ id: 'wait', action: 'getGameProgress', params: { game: 'chess' }, dependsOn: [prev], awaitEvent: { event: 'chess.finished' }, label: 'Wait for the game to finish' })
      prev = 'wait'
    }
  }
  if (!steps.length) return { status: 'none' }
  if (!name) name = cap(steps.map((s) => (s.label ?? s.action).toLowerCase()).slice(0, 2).join(' & '))
  else if (isAuto) name = `${name}: ${steps.map((s) => (s.label ?? s.action).toLowerCase()).slice(0, 2).join(' & ')}`
  return { status: 'ready', draft: { name: name.slice(0, 80), description: original.slice(0, 280), trigger, steps, immediate: !isAuto } }
}
