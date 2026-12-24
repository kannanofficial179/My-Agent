import { correctText } from './fuzzy'
import { parseWhen, type ParsedWhen } from './dates'

export type IntentName =
  | 'create_reminder' | 'create_note' | 'create_task' | 'complete_task' | 'list_tasks' | 'list_reminders' | 'search_notes' | 'delete_notes' | 'delete_note'
  | 'create_event' | 'set_alarm' | 'open_page' | 'start_game' | 'switch_game' | 'resume_game' | 'start_chess' | 'chess_color' | 'chess_difficulty' | 'chess_move'
  | 'hint' | 'undo' | 'restart' | 'chess_resign' | 'chess_analyse' | 'chess_why' | 'chess_status' | 'start_focus' | 'stop_focus' | 'check_progress'
  | 'change_theme' | 'explain' | 'web_search' | 'clear_history' | 'list_workflows' | 'new_conversation' | 'help' | 'greeting' | 'smalltalk' | 'plan_day' | 'calculate' | 'thanks' | 'yes' | 'no' | 'unknown'

export interface Entities {
  text: string
  title?: string; body?: string; when?: ParsedWhen
  game?: string; page?: string; query?: string; topic?: string
  color?: 'w' | 'b' | 'random'; level?: number; levelDelta?: number
  minutes?: number; move?: string; theme?: 'dark' | 'light' | 'toggle'
  period?: 'today' | 'week'; filter?: 'pending' | 'today' | 'all'; ref?: 'reminder' | 'task' | 'note' | 'event'
  scope?: 'all'
  talk?: 'how_are_you' | 'who' | 'creator' | 'joke' | 'time' | 'date' | 'bye' | 'compliment' | 'bored' | 'sorry' | 'ok' | 'love' | 'capabilities' | 'tip'
}
export interface Recognized { intent: IntentName; entities: Entities; confidence: number; normalized: string }
export interface RecognizeContext { activeGame?: string | null; page?: string }

export const GAME_ALIASES: [string, RegExp][] = [
  ['neuroquest', /\b(neuro ?quest|brain (challenge|quest))\b/],
  ['chess', /\bchess\b/], ['sudoku', /\bsudoku\b/], ['minesweeper', /\b(mine ?sweeper|mines)\b/], ['2048', /\b2048\b/], ['memory-match', /\b(memory( match| game)?|card matching|matching game)\b/],
  ['nonogram', /\b(nonogram|picross|griddlers?)\b/], ['hanoi', /\b(tower of hanoi|towers? of hanoi|hanoi)\b/], ['sliding', /\b(sliding( puzzle)?|15[- ]puzzle|slide puzzle)\b/], ['lights-out', /\blights? ?out\b/],
  ['sequence', /\b(sequence( challenge)?|number patterns?|number sequences?)\b/], ['river', /\b(river( crossing)?|wolf goat cabbage|missionaries)\b/], ['spatial', /\b(spatial( reasoning)?|mental rotation)\b/],
]
export const GAME_NAMES: Record<string, string> = { chess: 'Chess', sudoku: 'Sudoku', minesweeper: 'Minesweeper', '2048': '2048', 'memory-match': 'Memory Match', nonogram: 'Nonogram', hanoi: 'Tower of Hanoi', sliding: 'Sliding Puzzle', 'lights-out': 'Lights Out', sequence: 'Sequence Challenge', river: 'River Crossing', spatial: 'Spatial Reasoning', neuroquest: 'NeuroQuest' }

export const PAGES: [string, string, RegExp][] = [
  ['/share', 'Share', /\b(share|sharing)\b/], ['/music', 'Music', /\b(music|music library|music player|my songs)\b/], ['/workflows', 'Workflows', /\b(workflows?|automations?|routines?)\b/], ['/games', 'Chess history', /\b(chess history|game history|my past games|past games)\b/], ['/tasks', 'Tasks', /\b(tasks?|to-?dos?|todo list)\b/],
  ['/notes', 'Notes', /\bnotes?\b/], ['/settings', 'Settings', /\b(settings?|preferences|options)\b/], ['/calendar', 'Calendar', /\b(calendar|schedule|agenda)\b/], ['/progress', 'Progress', /\b(progress|statistics|stats|analytics)\b/],
  ['/hub', 'Games', /\b(game hub|games hub|all games|games)\b/], ['/puzzles', 'Puzzles', /\bpuzzles?\b/], ['/openings', 'Openings', /\bopenings?\b/], ['/learn', 'Lessons', /\blessons?\b/], ['/coach', 'AI Coach', /\b(coach|ai coach)\b/],
  ['/browser', 'Browser', /\b(?:web )?browser\b/], ['/leaderboard', 'Leaderboard', /\bleaderboard\b/], ['/achievements', 'Achievements', /\bachievements?\b/], ['/profile', 'Profile', /\bprofile\b/], ['/', 'Home', /\b(home|dashboard|main screen|home screen)\b/],
]

const LEVELS: [RegExp, number][] = [[/\bbeginner\b/, 1], [/\b(very easy)\b/, 1], [/\beasy\b/, 2], [/\bcasual\b/, 3], [/\b(intermediate|medium|normal)\b/, 4], [/\badvanced\b/, 5], [/\b(very hard)\b/, 7], [/\b(hard|difficult|tough)\b/, 6], [/\bexpert\b/, 6], [/\bmaster\b/, 7], [/\bgrand ?master\b/, 8], [/\b(maximum|strongest|hardest)\b/, 8]]
const MOVE_RE = /\b([a-h][1-8]\s*[-x]?\s*[a-h][1-8][qrbn]?|o-o-o|o-o|0-0-0|0-0|[kqrbn][a-h]?[1-8]?x?[a-h][1-8][+#]?|[a-h]x[a-h][1-8](?:=[qrbn])?[+#]?|[a-h][1-8](?:=[qrbn])?[+#]?)\b/i

const pad = (s: string) => ` ${s} `
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s:,.;-]+|[\s:,.;!?-]+$/g, '').trim()
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)

export function findGame(t: string): string | undefined { for (const [id, re] of GAME_ALIASES) if (re.test(t)) return id }
export function findPage(t: string): { path: string; label: string } | undefined { for (const [path, label, re] of PAGES) if (re.test(t)) return { path, label } }
export function findLevel(t: string): number | undefined { const m = /\blevel (\d)\b/.exec(t); if (m && +m[1] >= 1 && +m[1] <= 8) return +m[1]; for (const [re, n] of LEVELS) if (re.test(t)) return n }
export function findMinutes(t: string): number | undefined {
  const m = /(\d+(?:\.\d+)?|an|a|half an)\s*[- ]?(minutes?|mins?|hours?|hrs?|h)\b/.exec(t); if (!m) return undefined
  const q = m[1] === 'half an' ? 0.5 : m[1] === 'an' || m[1] === 'a' ? 1 : Number(m[1]); return Math.round(/^h/.test(m[2]) ? q * 60 : q)
}

/** Remove date/time phrases and connective words from a title ("buy a spoon tomorrow at 10 am" → "buy a spoon"). */
export function stripWhen(text: string, w: ParsedWhen): string {
  let s = text
  for (const phrase of w.consumed) s = s.replace(new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ')
  s = s.replace(/\b(at|on|by|for|in the|in|this|next)\s*$/i, '').replace(/^\s*(at|on|by|for|in)\s+/i, '')
  return clean(s)
}

function detectColor(t: string): 'w' | 'b' | 'random' | undefined {
  let m = /\byou('ll| will)? (?:play|be|take|are|go)(?: as)? (black|white)\b/.exec(t); if (m) return m[2] === 'black' ? 'w' : 'b'          // AI colour → player's colour
  m = /\bi('ll| will| want to| wanna)? (?:play|be|take|go)(?: as)? (black|white)\b/.exec(t); if (m) return m[2] === 'black' ? 'b' : 'w'
  m = /\b(?:play|as|with) (black|white)\b/.exec(t); if (m) return m[1] === 'black' ? 'b' : 'w'
  if (/\b(random colou?r|any colou?r|you choose|surprise me)\b/.test(t)) return 'random'
}


type Talk = NonNullable<Entities['talk']>
/** Exact-shape small-talk questions. Anything with extra content (a task, a game, a time) is left to the other rules. */
function smallTalk(b: string): Talk | undefined {
  if (/^(how are you|how are you doing|how r u|how do you do|how is it going|hows it going|how are things|how have you been|whats up|what's up|wassup|you ok|are you ok|are you okay|how you doing)( today| now| bot| buddy)?$/.test(b)) return 'how_are_you'
  if (/^(who are you|what are you|what is your name|whats your name|what's your name|your name|tell me about yourself|introduce yourself|are you a (bot|robot|human|real person|ai)|are you real)$/.test(b)) return 'who'
  if (/^(who (made|created|built|developed|programmed) you|who is your (creator|developer|maker|owner)|where do you live|are you (chatgpt|gpt|online))$/.test(b)) return 'creator'
  if (/^(tell me a joke|say a joke|joke|make me laugh|another joke|one more joke|tell me another joke|got any jokes|do you know any jokes)$/.test(b)) return 'joke'
  if (/^((what|whats|what's) (is )?(the )?(current )?time( is it)?( now| right now)?|what time is it( now| right now)?|time( now| please)?|current time|tell me the time|do you have the time)$/.test(b)) return 'time'
  if (/^((what|whats|what's) (is )?(the |todays |today's )?(date|day)( is it)?( today| now)?|what day is it( today)?|today's date|todays date|date today|current date|which day is it)$/.test(b)) return 'date'
  if (/^(bye|goodbye|good bye|see you|see ya|cya|later|good night|gn|take care|i am leaving|im leaving|talk to you later|ttyl)( later| soon| tomorrow)?$/.test(b)) return 'bye'
  if (/^(you are (great|awesome|amazing|smart|cool|good|nice|the best|helpful)|you're (great|awesome|amazing|smart|cool|good|nice|the best|helpful)|good (bot|job|boy)|well done|nice work|great job|good work|awesome|amazing|nice|cool|great|perfect|wow|brilliant|super|excellent)$/.test(b)) return 'compliment'
  if (/^(i am bored|im bored|i'm bored|bored|i am sad|im sad|i'm sad|i am tired|im tired|i'm tired|i feel (bored|sad|tired|stressed|lonely)|i am stressed|im stressed|i'm stressed)$/.test(b)) return 'bored'
  if (/^(sorry|my bad|i am sorry|im sorry|i'm sorry|oops|my mistake)$/.test(b)) return 'sorry'
  if (/^(ok+|okay|k|fine|alright|got it|i see|understood|hmm+|hm+|oh|ah|aha|lol|haha+|hehe)$/.test(b)) return 'ok'
  if (/^(i love you|love you|i like you|i love this app|i like this app)$/.test(b)) return 'love'
  if (/^(what (else )?can i ask( you)?|give me (a )?(tip|idea|suggestion)|any (tips?|ideas?|suggestions?)|suggest something|what should i do( now| today)?|surprise me|recommend something|what now)$/.test(b)) return 'tip'
  return undefined
}

export function recognize(raw: string, now: Date, ctx: RecognizeContext = {}): Recognized {
  const original = raw.trim()
  const normalized = correctText(original).replace(/[’‘]/g, "'")
  const t = normalized.toLowerCase().replace(/\s+/g, ' ')
  const T = pad(t)
  const ent: Entities = { text: original }
  const done = (intent: IntentName, confidence = 0.9, e: Partial<Entities> = {}): Recognized => ({ intent, entities: { ...ent, ...e }, confidence, normalized })
  const game = findGame(t)
  const inChess = ctx.activeGame === 'chess' || /\/play$/.test(ctx.page ?? '')

  // ---- conversation control
  if (/^(yes|yeah|yep|yup|sure|ok(ay)?|confirm|go ahead|do it|please do|correct|absolutely)\b/.test(t) && t.split(' ').length <= 5) return done('yes', 0.95)
  if (/^(no|nope|nah|cancel|never ?mind|don'?t|stop that|not now)\b/.test(t) && t.split(' ').length <= 5) return done('no', 0.95)
  if (/\b(new|fresh|another) (conversation|chat)\b|\bstart over (the )?(chat|conversation)\b/.test(t)) return done('new_conversation')
  if (/\b(clear|delete|erase|wipe|forget)\b.*\b(chat|conversation|assistant)( history| context| memory)?\b|\bforget (everything|our conversation)\b/.test(t)) return done('clear_history')

  // ---- small talk (whole-message patterns; checked first so a casual "hi" never falls through to search)
  { const bare = t.replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim()
    const GREET = /^(h+i+|h+e+y+a?|hel+o+|hallo|hiya|yo+|sup|hola|namaste|vanakkam|howdy|greetings|good (morning|afternoon|evening|night)|gm|gn)( (there|buddy|friend|bro|bot|assistant|hobbay|grandmaster|ai|everyone|all))*$/
    const tail = bare.replace(/^(h+i+|h+e+y+a?|hel+o+|hallo|hiya|yo+|hola|namaste|vanakkam|howdy)( (there|buddy|friend|bro|bot|assistant|ai))? ?/, '')
    if (GREET.test(bare)) return done('greeting', 0.95)
    if (tail !== bare && tail.length > 0) { const r = smallTalk(tail); if (r) return done('smalltalk', 0.9, { talk: r }) }
    const r = smallTalk(bare); if (r) return done('smalltalk', 0.9, { talk: r }) }

  // ---- planning a day (an instruction — "how can I organise my day?" is a question and goes to the knowledge base)
  if (/\b(plan|organi[sz]e|schedule|structure|arrange|map out|sort out)\b.*\b(my |the )?(day|today|tomorrow|morning|afternoon|evening)\b/.test(t) && !/^(how|what|why|when|can you explain|explain|tips|any tips|give me tips|teach)\b|\b(meeting|appointment|event|class|interview|call with)\b/.test(t)) return done('plan_day', 0.9)

  // ---- destructive note requests (always high risk)
  if (/\b(delete|remove|erase|wipe|clear|trash)\b.*\b(all|every)( of)?( my)? notes?\b|\b(delete|remove|erase|wipe|clear)\b( all)? my notes\b/.test(t)) return done('delete_notes', 0.95, { scope: 'all' })
  { const m = /\b(delete|remove|erase)( the| my)? note (about|on|called|titled|named|with|regarding)? ?(.+)/.exec(t); if (m) return done('delete_note', 0.85, { query: clean(m[4]) }) }

  // ---- workflows
  if (/\b(show|list|open|see|view)( me)?( all)?( of)?( my)? (workflows?|automations?|routines?)\b/.test(t)) return done('list_workflows')

  // ---- chess
  if (/\bwhy did you (move|play|go|choose)|\bwhy (that|this|your) move\b|\bexplain (your|that|the) move\b/.test(t)) return done('chess_why')
  if (/\b(analy[sz]e|analysis)\b/.test(t) && (game === 'chess' || inChess || /\b(game|match|mistakes?|board)\b/.test(t))) return done('chess_analyse')
  if (/\b(resign|i give up|i quit)\b/.test(t) && (inChess || game === 'chess' || t.split(' ').length <= 3)) return done('chess_resign')
  if (/\b(show|what'?s|where|describe|display)( me)?( the)?( current)? (board|position)\b|what does the (board|position) look like|how does the (board|position) look/.test(t) && (inChess || game === 'chess' || /\bboard\b/.test(t))) return done('chess_status')
  if (/\b(harder|stronger|tougher|easier|weaker|softer)\b/.test(t) && (inChess || game === 'chess' || /\bplay\b/.test(t))) {
    const much = /\b(much|way|a lot)\b/.test(t) ? 2 : 1
    return done('chess_difficulty', 0.9, { levelDelta: /\b(easier|weaker|softer)\b/.test(t) ? -much : much })
  }
  if (/\b(set|change|make|put|use|increase|decrease|raise|lower)\b.*\b(difficulty|level|strength)\b|\bdifficulty (to|at)\b/.test(t) && (inChess || game === 'chess' || findLevel(t) !== undefined)) {
    const lv = findLevel(t); if (lv) return done('chess_difficulty', 0.9, { level: lv })
    if (/\b(increase|raise)\b/.test(t)) return done('chess_difficulty', 0.85, { levelDelta: 1 }); if (/\b(decrease|lower)\b/.test(t)) return done('chess_difficulty', 0.85, { levelDelta: -1 })
  }
  { // starting a chess game (colour / level may be included)
    const wantsPlay = /\b(play|start|begin|have|want|wanna|launch|open|new|let'?s|lets|another)\b/.test(t)
    if (game === 'chess' && (wantsPlay || findLevel(t) !== undefined || detectColor(t) !== undefined) && !/\b(history|analy|puzzle|lesson|opening|coach)/.test(t)) return done('start_chess', 0.95, { color: detectColor(t), level: findLevel(t) })
    if (/\bplay( me| with me)? (a )?game with you\b|\bplay (me )?(a )?game\b/.test(t) && !game && !ctx.activeGame) return done('start_chess', 0.6, { color: detectColor(t), level: findLevel(t) })
  }
  if (inChess || game === 'chess') {
    const c = detectColor(t); if (c && /\b(you|i)\b/.test(t)) return done('chess_color', 0.9, { color: c })
  }
  if (/\b(restart|reset|start over|new game|play again|rematch)\b/.test(t) && (inChess || game === 'chess' || t.split(' ').length <= 3)) return done('restart', 0.85)
  if (/\b(undo|take back|takeback|go back)\b/.test(t) && !/\bundo (the )?(note|task)/.test(t)) return done('undo', 0.85)
  if (/\b(hint|clue|help me (with )?(my |the )?(move|puzzle)|what should i (play|do|move)|best move|any ideas)\b/.test(t)) return done('hint', 0.85)
  { // a bare move like "e4", "Nf3", "e2e4", "play e5"
    const stripped = normalized.replace(/^(i('ll| will)? )?(play|move|go|push|take|try)\s+/i, '').replace(/^(my move( is)?|move:?)\s*/i, '').trim().replace(/[.!]+$/, '')
    const m = MOVE_RE.exec(stripped)
    if (m && stripped.replace(m[0], '').trim() === '' && (inChess || /[a-h][1-8]\s*[-x]?\s*[a-h][1-8]/i.test(stripped))) return done('chess_move', 0.9, { move: normaliseMove(m[1]) })
  }

  // ---- focus
  if (/\b(stop|end|cancel|finish|quit)\b.*\b(focus|pomodoro)\b/.test(t)) return done('stop_focus')
  if (/\b(focus|pomodoro|deep work)\b/.test(t) && /\b(start|begin|set|run|launch|open|i want|let'?s|lets|need)\b/.test(t)) return done('start_focus', 0.9, { minutes: findMinutes(t), title: undefined })
  if (/^focus (for )?\d+/.test(t)) return done('start_focus', 0.85, { minutes: findMinutes(t) })

  // ---- reminders / alarms / events
  if (/\b(set|create|add|make|wake me)( me)?( up)?( an?| the| my| new)? alarm\b|\bwake me( up)? (at|in)\b|\balarm (for|at)\b/.test(t)) { const w = parseWhen(t, now); return done('set_alarm', 0.9, { when: w, title: label(t) }) }
  if (/\bremind(er)?\b|\bdon'?t let me forget\b|\bmake sure i (remember|don'?t forget)\b/.test(t) && !/\b(show|list|what|see|view|my upcoming)\b.*\breminders\b/.test(t)) {
    const w = parseWhen(t, now)
    const m = /(?:remind(?:er)?(?: me)?|set(?: a| up a)? reminder|add(?: a)? reminder|make(?: a)? reminder)\s*(?:(?:to|about|that|for)\b|:)?\s*(.*)/.exec(t) ?? /(?:don'?t let me forget|make sure i (?:remember|don'?t forget))(?: to\b)?\s*(.*)/.exec(t)
    let title = m ? stripWhen(m[1], w) : ''
    title = title.replace(/^(to|about|that|for)\s+/, '')
    return done('create_reminder', 0.95, { title: title ? cap(title) : undefined, when: w })
  }
  if (/\b(show|list|what are|see|view|check)( me)?( all)?( my)?( upcoming)? reminders\b|\bwhat reminders\b/.test(t)) return done('list_reminders')
  if (/\b(schedule|book)\b|\b(add|put)\b.*\b(to|on|in) (my )?calendar\b|\b(create|add|new)( an?)? (event|appointment|meeting)\b|\bcalendar event\b/.test(t) && !/\b(show|list|open|view)\b/.test(t)) {
    const w = parseWhen(t, now)
    const m = /(?:schedule|book|add|create|put)(?: an?| the| my| new)?(?: calendar)?(?: event| appointment| meeting)?\s*(?:called|named|for|about|:)?\s*(.*?)(?:\s+(?:to|on|in) (?:my )?calendar)?$/.exec(t)
    const title = m ? stripWhen(m[1], w).replace(/^(to|for|about)\s+/, '') : ''
    return done('create_event', 0.85, { title: title ? cap(title) : undefined, when: w })
  }

  // ---- notes
  if (/\b(show|find|search|look for|look up|open|see|get)\b.*\bnotes?\b.*\b(about|on|for|containing|with|regarding)\b/.test(t)) { const m = /\b(?:about|on|for|containing|with|regarding)\s+(.+)$/.exec(t); return done('search_notes', 0.85, { query: m ? clean(m[1]) : undefined }) }
  if (/\b(show|find|search|look for)\b.*\b(that|the last|my last|the) note\b|\bshow that note\b|\bopen that note\b/.test(t)) return done('search_notes', 0.7, { ref: 'note' })
  if (/\b(create|make|add|write|take|save|start|new|jot|put)\b.*\bnotes?\b|\bjot (this )?down\b|\bwrite (this |that )?down\b|\bnote (to self|that)|^note\s*:/.test(t) && !/\b(show|list|my notes|open|go to|take me)\b/.test(t.replace(/take (a )?note/, ''))) {
    const m = /\bnotes?\s*(?:about|on|for|called|titled|named|regarding|that says|saying|:|that)\s*(.+)$/.exec(t) ?? /\b(?:jot|write) (?:this |that )?down:?\s*(.+)$/.exec(t) ?? /\bnotes?\s+(.+)$/.exec(t)
    const raw0 = m ? clean(m[1]) : ''
    const content = /^(and |then )?(save|store|keep|write|add|put)( it| this| that)?( down| too| there)?$/.test(raw0) ? '' : raw0
    const isShort = content.split(' ').length <= 8 && !/[.!?]\s/.test(content)
    return done('create_note', 0.9, { title: content ? cap(content) : undefined, body: !isShort ? content : undefined })
  }

  // ---- tasks
  if (/\b(show|list|what are|what'?s|see|view|get|display|find|check|give me|tell me|do i have|any)\b.*\b(tasks?|to-?dos?)\b|\b(unfinished|incomplete|outstanding|undone|open|remaining) (work|things|items)\b|\bwhat do i (have|need) to do\b|\bwhat'?s on my (list|plate)\b|\bmy pending\b|\bpending tasks\b/.test(t)) {
    return done('list_tasks', 0.9, { filter: /\btoday\b|today'?s\b/.test(t) ? 'today' : /\ball\b/.test(t) ? 'all' : 'pending' })
  }
  if (/\b(mark|set)\b.*\b(done|complete|completed|finished)\b|\b(complete|finish|tick off|check off|cross off)\b( the)?( task)?\b|\bi (just )?(finished|completed|did)\b/.test(t) && !/\bfocus|sudoku|chess\b|^(please )?(add|new|create|make)( a| another)? (task|to-?do)\b|\bi (just )?did (nothing|not)\b/.test(t)) {
    const m = /\b(?:mark|set)(?: the)?(?: task)?\s+(.+?)\s+(?:as )?(?:done|complete|completed|finished)\b/.exec(t) ?? /\b(?:complete|finish|tick off|check off|cross off)\b(?: the)?(?: task)?\s*(.*)$/.exec(t) ?? /\bi (?:just )?(?:finished|completed|did)\s+(.*)$/.exec(t)
    const q = m ? clean(m[1]).replace(/^(the|my|that)\s+/, '') : ''
    const isRef = /^(that|it|this|that task|the task|the one i (just )?(created|added))?$/.test(q) || /\bthat\b/.test(t)
    return done('complete_task', 0.85, { query: isRef ? undefined : q || undefined, ref: isRef ? 'task' : undefined })
  }
  if (/\b(add|create|make|new)\b.*\b(tasks?|to-?dos?)\b|\badd\b.*\bto (my )?((tasks|to-?do|todo)( list)?|list)\b|\bi need to\b|\btask:/.test(t) && !/\bshow\b|^list\b|\blist (my|all|the)\b/.test(t)) {
    const w = parseWhen(t, now)
    const m = /\bi need to\s+(.+)$/.exec(t) ?? /\badd\s+(.+?)\s+to (?:my )?(?:(?:tasks|to-?do|todo)(?: list)?|list)\b/.exec(t) ?? /\b(?:tasks?|to-?dos?)\s*(?:to|called|named|for|about|:)\s*(.+)$/.exec(t) ?? /\b(?:add|create|make|new)(?: a| another)? (?:tasks?|to-?dos?)\s+(.+)$/.exec(t)
    const title = m ? stripWhen(m[1], w).replace(/^(to|for|about)\s+/, '') : ''
    return done('create_task', 0.9, { title: title ? cap(title) : undefined, when: w })
  }

  // ---- progress & settings
  if (/\b(how am i doing|how was my (day|week)|how'?s my (day|week|progress))\b|\b(show|check|see|view|give|what'?s|what is)\b.*\b(progress|stats|statistics|productivity|training history|report|summary)\b/.test(t)) return done('check_progress', 0.9, { period: /\b(week|weekly)\b/.test(t) ? 'week' : 'today' })
  if (/\b(dark|light)( mode| theme)?\b|\b(toggle|switch|change)( the)? theme\b/.test(t) && /\b(switch|change|turn|go|set|use|toggle|enable|please|mode|theme)\b/.test(t) && !/\bexplain|what is\b/.test(t)) {
    return done('change_theme', 0.9, { theme: /\bdark\b/.test(t) ? 'dark' : /\blight\b/.test(t) ? 'light' : 'toggle' })
  }

  // ---- games & navigation
  if (game && game !== 'chess') {
    if (/\b(resume|continue|pick up)\b/.test(t)) return done('resume_game', 0.9, { game })
    if (/\bswitch\b/.test(t)) return done('switch_game', 0.9, { game })
    if (/\b(open|show|start|play|launch|begin|go to|take me|new|let'?s|lets|i want|give me|another)\b/.test(t) || t.split(' ').length <= 3) return done('start_game', 0.9, { game, level: findLevel(t) })
  }
  if (game === 'chess' && /\b(resume|continue)\b/.test(t)) return done('resume_game', 0.9, { game })
  if (/\b(resume|continue)\b.*\b(game|match|playing)\b|\bcontinue our (chess )?game\b/.test(t)) return done('resume_game', 0.8, { game: game ?? ctx.activeGame ?? 'chess' })
  if (/\b(open|go to|go|take me to|take me|head to|navigate to|bring up|switch to|visit|show me|show|back to)\b/.test(t)) {
    const p = findPage(t)
    if (p) return done('open_page', 0.9, { page: p.path, title: p.label })
  }
  if (/\b(show|open|bring up)\b/.test(t) && /\b(me )?(my )?(today'?s )?(tasks|notes|calendar|settings)\b/.test(t)) { const p = findPage(t); if (p) return done('open_page', 0.8, { page: p.path, title: p.label }) }

  // ---- information
  if (/\b(search( the)?( internet| web| online)?( for)?|google|look up|find (information|info|out) (about|on)|latest news|what'?s the latest|current prices?|check (the )?(current )?prices?|news about)\b/.test(t)) {
    const m = /\b(?:search(?: the)?(?: internet| web| online)?(?: for)?|google|look up|find (?:information|info|out) (?:about|on)|news about|latest news (?:on|about)?|check (?:the )?(?:current )?prices? (?:of|for))\s*(.*)$/.exec(t)
    return done('web_search', 0.9, { query: m && clean(m[1]) ? clean(m[1]) : clean(t.replace(/^(what'?s|what is) the latest\s*/, '')) })
  }
  { const m = /^(?:please )?(?:can you |could you )?(?:explain|what is|what are|what'?s|what was|tell me about|define|how does|how do|how do i|why is|why are|teach me( about)?|describe)\s+(?:to me )?(?:an? |the )?(.+)$/.exec(t)
    if (m) return done('explain', 0.8, { topic: clean(m[m.length - 1]) }) }

  // ---- small talk
  if (/\b(what can you do|help me|what do you do|how do i use you|help)\b/.test(t) && t.split(' ').length <= 6) return done('help')
  if (/\b(thanks|thank you|thx|cheers)\b/.test(t)) return done('thanks')
  if (/^(hi|hello|hey|yo|hiya|good (morning|afternoon|evening))\b/.test(t) && t.split(' ').length <= 5) return done('greeting')
  void T
  return done('unknown', 0.2)
}

/** Canonical text for a typed move: squares lower-case, piece letters upper-case, castling as O-O. */
export function normaliseMove(raw: string): string {
  let m = raw.replace(/s+/g, '').replace(/^0-0-0$/i, 'O-O-O').replace(/^0-0$/i, 'O-O').replace(/^o-o-o$/i, 'O-O-O').replace(/^o-o$/i, 'O-O')
  if (/^O-O/.test(m)) return m
  m = m.replace(/^([a-h][1-8])-?([a-h][1-8])([qrbn])?$/i, (_x, a, b, p) => `${a.toLowerCase()}${b.toLowerCase()}${(p ?? '').toLowerCase()}`)
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)) return m
  if (/^[kqrn]/i.test(m) && /[a-h]/i.test(m[1] ?? '') || /^[kqrn][1-8]/i.test(m) || /^b[a-h]/.test(m)) m = m[0].toUpperCase() + m.slice(1).toLowerCase()
  else if (/^[KQRBN]/.test(m)) m = m[0] + m.slice(1).toLowerCase()
  else m = m.toLowerCase()
  return m.replace(/=([qrbn])/i, (_x, p) => `=${p.toUpperCase()}`)
}

function label(t: string): string | undefined {
  const m = /\b(?:called|named|labell?ed|for|:)\s+([a-z][a-z ]{2,30})$/.exec(t); return m && !/\d/.test(m[1]) ? cap(clean(m[1])) : undefined
}
