import type { WorkflowStep, WorkflowTrigger } from '@/db/types'
import { correctText } from '../nlp/fuzzy'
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

type Ctx = { hasPayload: boolean; hasWait: boolean; now: Date; when?: ParsedWhen; immediate: boolean }
interface Mapped { step: Omit<WorkflowStep, 'id' | 'dependsOn'>; ask?: { missing: 'time' | 'ampm' | 'date'; when: ParsedWhen; what: string }; awaitsFinish?: boolean }

function mapClause(c: string, ctx: Ctx): Mapped | null {
  const t = c.trim()
  if (/\banaly[sz]e\b/.test(t)) return { step: { action: 'analyseChessGame', params: ctx.hasPayload ? { gameId: '{{payload.gameId}}' } : {}, label: 'Analyse the game for mistakes' } }
  if (/\b(remind me|reminder)\b/.test(t)) {
    const m = /(?:remind me|reminder)\s*(?:to|about|that|for)?\s*(.*)$/.exec(t)
    const w = mergeWhen(ctx.when, parseWhen(t, ctx.now))
    const title = cap(stripWhen(m?.[1] ?? '', w).replace(/^(to|about|that|for)\s+/, '')) || 'Practise'
    const clk = clock(w)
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

const VERBS = '(?:save|record|remind|create|add|show|analy[sz]e|open|start|play|increase|raise|lower|decrease|summari[sz]e|suggest|notify|tell|display|list|give|set)'
const SPLIT = new RegExp(`\\s*,\\s*(?:and\\s+)?(?=${VERBS}\\b)|\\s+and then\\s+|\\s+then\\s+|\\s+and\\s+(?=${VERBS}\\b)`)

const EVENT_PHRASES: [RegExp, string, Record<string, unknown> | undefined][] = [
  [/\b(finish|complete|end|play|win|lose)\b.*\bchess( game| match)?\b|\bchess game (ends|finishes|is over)\b/, 'chess.finished', undefined],
  [/\b(finish|complete|end)\b.*\b(focus|pomodoro)\b/, 'focus.completed', undefined],
  [/\b(finish|complete|tick off)\b.*\btasks?\b/, 'task.completed', undefined],
  [/\b(finish|complete|end|win)\b.*\bgame\b/, 'game.completed', undefined],
  [/\b(create|add|save|write)\b.*\bnote\b/, 'note.created', undefined],
  [/\b(dismiss|clear|acknowledge)\b.*\breminder\b/, 'reminder.dismissed', undefined],
]
const EVENT_NAME: Record<string, string> = { 'chess.finished': 'When a chess game ends', 'focus.completed': 'When a focus session ends', 'task.completed': 'When a task is completed', 'game.completed': 'When a game is completed', 'note.created': 'When a note is created', 'reminder.dismissed': 'When a reminder is dismissed' }

export function parseWorkflow(raw: string, now: Date, opts: { when?: ParsedWhen } = {}): NlResult {
  const original = raw.trim()
  const t = correctText(original).replace(/[’‘]/g, "'").toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '')
  let trigger: WorkflowTrigger = { type: 'manual' }
  let rest = t; let name = ''
  let hasPayload = false; let immediate = true

  // ---- schedule: "every morning at 8 …", "daily at 7:30 …", "every Sunday evening …", "every weekday at 9 …"
  const sch = /^(?:please |can you |could you )?(?:every|each|daily|weekly)\s*(day|morning|evening|night|afternoon|weekdays?|weekends?|week|sunday|monday|tuesday|wednesday|thursday|friday|saturday)?\s*(?:(morning|evening|night|afternoon)\s+)?(.*)$/.exec(t)
  if (sch && /^(?:please |can you |could you )?(?:every|each|daily|weekly)\b/.test(t)) {
    const unit = sch[1] ?? (/^weekly/.test(t) ? 'week' : 'day'); const pod = sch[2] ?? (/^(morning|evening|night|afternoon)$/.test(unit) ? unit : undefined)
    const timeText = sch[3] ?? ''
    const m = /^(?:at |around |by )?((?:\d{1,2})(?::\d{2})?\s*(?:am|pm)?|noon|midnight)\b[,\s]*(.*)$/.exec(timeText.replace(/^,\s*/, ''))
    const w = mergeWhen(opts.when, parseWhen(`${pod ? `in the ${pod} ` : ''}${m ? `at ${m[1]}` : ''}`, now))
    const body = (m ? m[2] : timeText).replace(/^,\s*/, '').replace(/^(?:at\s+)/, '')
    const c = clock(w)
    if (c.missing) return { status: 'ask', missing: c.missing, when: { ...w, consumed: [] }, what: 'automation' }
    let days: number[] = []
    if (/^weekdays?$/.test(unit)) days = [1, 2, 3, 4, 5]; else if (/^weekends?$/.test(unit)) days = [0, 6]; else if (unit in DAYS) days = [DAYS[unit]]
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
      const ev = /^(?:when(?:ever)?|after|once|each time|every time)\s+(?:i\s+|a\s+|an\s+|my\s+|the\s+|every\s+)?(.*?)\s*,\s*(.*)$/.exec(t) ?? /^(?:when(?:ever)?|after|once|each time|every time)\s+(i\s+(?:finish|complete|end)\s+(?:a|an|my|the|every)?\s*[a-z ]+?)\s+(?=(?:analy[sz]e|create|add|save|show|remind|raise|increase|lower|decrease|notify|tell|suggest)\b)(.*)$/.exec(t)
      if (ev) {
        const phrase = ev[1]; const hit = EVENT_PHRASES.find(([re]) => re.test(phrase))
        if (!hit) return { status: 'error', message: `I can react to a finished chess game, focus session, task, game, note or dismissed reminder — I don't know how to watch for “${phrase}”.` }
        trigger = { type: 'event', event: hit[1], filter: hit[2] }; rest = ev[2]; hasPayload = true; immediate = false; name = EVENT_NAME[hit[1]]
      }
    }
  }

  const clauses = rest.split(SPLIT).map((x) => x.trim()).filter(Boolean)
  const isAuto = trigger.type !== 'manual'
  // A plain request is only a workflow when it asks for ≥2 things.
  if (!isAuto && clauses.length < 2) return { status: 'none' }
  if (!isAuto && clauses.some((c) => mapClause(c, { hasPayload, hasWait: false, now, when: opts.when, immediate }) === null)) return { status: 'none' }

  const wantsWait = !isAuto && clauses.some((c) => /\b(save|record|log)\b.*\b(result|score|outcome)\b/.test(c))
  const steps: WorkflowStep[] = []
  let prev: string | undefined
  for (const c of clauses) {
    const mapped = mapClause(c, { hasPayload, hasWait: wantsWait, now, when: opts.when, immediate })
    if (!mapped) return { status: 'error', message: `I couldn't turn “${c}” into something I'm allowed to do automatically. I can create notes, tasks and reminders, show summaries, change chess difficulty, start chess, focus or Sudoku, and analyse games.` }
    if (mapped.ask) return { status: 'ask', ...mapped.ask }
    const id = `s${steps.length + 1}`
    steps.push({ id: wantsWait && mapped.awaitsFinish ? 'play' : id, dependsOn: prev ? [prev] : [], ...mapped.step })
    prev = steps[steps.length - 1].id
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
