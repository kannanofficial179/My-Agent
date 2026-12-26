/**
 * The conversational layer: small talk, "how do I…" answers, questions about what is saved, the date, and "don't…".
 * It runs before the command rules, because those match on keywords: without it "how do I change the theme" changes the theme
 * and "I don't want to play chess" starts a game. Every rule here is narrow and returns null when it isn't sure.
 */
import { lockedOf } from '@/privacy/store'
import { usePA } from '@/pa/store'
import { useApp } from '@/store/app'
import { dateKey } from '@/pa/logic'
import * as musicLib from '@/music/library'
import type { AgentContext } from './context'
import type { Reply } from './dialogue'

type Exec = (action: string, params: unknown, opts?: { source?: 'chat' | 'voice' }) => Promise<Reply>
interface Deps { exec: Exec; search: (query: string) => Promise<Reply>; help: string; source: 'chat' | 'voice' }

const say = (text: string, chips?: string[]): Reply => ({ text, source: 'local', ok: true, chips })
let turn = 0
const pick = (list: string[]) => list[turn++ % list.length]
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const names = (list: string[]) => `${list.slice(0, 5).map((x) => `\n• ${x}`).join('')}${list.length > 5 ? `\n…and ${list.length - 5} more` : ''}`
const clock = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}` }

const FACTS = [
  'There are more possible games of chess than atoms in the observable universe.',
  'An octopus has three hearts, and two of them stop beating while it swims.',
  'Honey doesn’t spoil. Jars found in ancient Egyptian tombs were still edible.',
  'Chess started in India, as a game called chaturanga, about 1,500 years ago.',
  'A day on Venus is longer than its year.',
  'The first computer “bug” on record was a real moth, found in a relay in 1947.',
]

/** Fixed replies to whole messages. First match wins. */
const TALK: [RegExp, string[], string[]?][] = [
  [/^(good night|gn|night)( bobo| bro)?$/, ['Good night! Sleep well. 🌙', 'Good night. See you tomorrow.'], ['Set an alarm']],
  [/^(what (are|r) (you|u) doing|wyd)$/, ['Just here, waiting to help you. What are you up to?'], ['Show my tasks', 'Tell me a joke']],
  [/^how old are (you|u)$/, ['I’m software, so I don’t really have an age. I’m as old as this version of the app.']],
  [/^(can|do) (you|u) (speak|know|understand) (tamil|thanglish)$/, ['Yes! Write to me in Tamil, Thanglish or English. For example: “naalaiku 9 manikku remind pannu”.']],
  [/^(i had|today was|it was) a (bad|rough|terrible|hard) day.*$|^(bad day|not a good day)$/, ['I’m sorry it was a rough one. Do you want to talk about it, or would something light help, like music or a quick game?'], ['Play my music', 'Tell me a joke', 'Open Sudoku']],
  [/^(i am|im|i'm|i feel) (happy|good|great|fine|excited)( today| now)?$/, ['That’s good to hear! 😊 What made it a good one?', 'Love that. Anything you want to get done while the mood is good?'], ['Show my tasks', 'Play my music']],
  [/^(you are|you're|ur|u r) (stupid|dumb|useless|bad|an idiot|worst|not (working|good|smart|helping))$|^(stupid|useless) (bot|bobo)$/, ['Sorry about that. Tell me what you wanted and I’ll try again, or say “what can you do” to see what I’m good at.'], ['What can you do?']],
  [/^(nice|glad|good) to (meet|see) you( too)?$/, ['Nice to meet you too! 😊 What can I do for you?']],
  [/^(are you|r u) (there|here|listening|awake|alive)$|^(hello)?\s*anyone there$/, ['Yes, I’m here. What do you need?']],
  [/^(sing( me)?( a)? song|can you sing)$/, ['I can’t sing, and you should be grateful. 😄 I can play you one though.'], ['Play my music']],
  [/^what('s| is)? your fav(ou?rite)? (game|thing)$/, ['Chess, obviously. Want to find out if I’m any good?'], ['Let’s play chess']],
  [/^do you (like|love) me$/, ['Of course. You’re my favourite person to remind about things. 😊']],
  [/^(motivate me|i need motivation|give me (some )?motivation|inspire me)$/, ['Pick the smallest thing on your list and do only that for five minutes. Starting is the hard part; carrying on is easier.', 'You don’t need to feel ready. Open the work, do one line of it, and see what happens.'], ['Show my tasks', 'Start a 25 minute focus session']],
  [/^(i am|im|i'm|i feel)( feeling)?( so| very)? lazy$|^i (don'?t|dont) feel like (working|studying|doing anything)$/, ['That happens. Try just ten minutes of focus, and you’re allowed to stop after that.'], ['Focus for 10 minutes', 'Show my tasks']],
  [/^(i am|im|i'm)( so| very)? hungry$/, ['Then food first, everything else after. 🍛 Want a reminder to come back to something later?']],
  [/^i (can'?t|cant|cannot|am unable to) sleep$|^i need to (sleep|rest|relax)( now)?$/, ['Put the phone down for a bit if you can. I can play something calm, or set an alarm so the morning is taken care of.'], ['Play relaxing music', 'Set an alarm for 7 am']],
  [/^(talk to me|lets chat|let's chat|can we (talk|chat)|i need to talk( to you)?|i want to (talk|chat)( to you| with you)?|chat with me)$/, ['Sure, I’m listening. How’s your day going?'], ['I had a bad day', 'Tell me a joke', 'Tell me a fun fact']],
  [/^what do you think$/, ['About what? Tell me a bit more. I’m better with your tasks, plans and games than with opinions, but I’ll try.']],
  [/^(really|seriously|for real)$/, ['Really. 🙂']],
  [/^(why|what|huh|wait|wait what|what do you mean|i (don'?t|dont) understand)$/, ['Sorry if that wasn’t clear. Tell me what you want in your own words, like “remind me to call mom at 6 pm” or “show my tasks”.'], ['What can you do?']],
  [/^(hmm+|hm+|oh)( ok(ay)?)?$|^ok(ay)? (ok(ay)?|cool|fine|nice)$/, ['Okay. Tell me whenever you need something.']],
  [/^(ok+|okay|k)$/, ['Okay. Tell me whenever you need something.', '👍']],
  [/^(something else|anything else|what else)$/, ['I can plan your day, play music, set a reminder, or play you at chess. Which sounds good?'], ['Plan my day', 'Play my music', 'Let’s play chess']],
  [/^(is my data (safe|private)|is (this|it) (safe|private)|do you (store|save|sell) my data)$/, ['Your notes, tasks and music are stored on this device. If you sign in, a private copy is also kept in your own account. Web search only sends your search words, and only after you allow it. You can lock pages in Settings → Privacy lock.'], ['Open settings']],
  [/^(do you|does (this|it)( app)?|can (you|i use (this|it))) (work )?(offline|without (the )?(internet|net|wifi))$/, ['Yes. Tasks, notes, reminders, games and chat with me work with no internet. YouTube songs and web search need a connection.']],
  [/^what games (do you have|are there|can i play)$/, ['Chess, Sudoku, Nonogram, Tower of Hanoi, Minesweeper, 2048, Lights Out, Sliding Puzzle, Memory Match, Sequence Challenge, River Crossing and Spatial Reasoning.'], ['Let’s play chess', 'Open Sudoku', 'Open games']],
  [/^i (need|want) to (ask|tell) you (something|a question)$/, ['Go ahead, I’m listening.']],
  [/^i did nothing( today)?$/, ['Some days are for that. Want to do one small thing before it ends, or just leave it?'], ['Show my tasks', 'Plan my day']],
  [/^i took a note in .*$/, ['Nice. Do you want me to save something from it here as well?'], ['Take a note']],
]

/** "How do I…" is a request for instructions, never for the thing itself. */
const HOW: [RegExp, string, string[]?][] = [
  [/\b(delete|remove|clear)\b.*\bnotes?\b/, 'Open Notes and delete the ones you don’t want. Or tell me “delete the note about …” or “delete all my notes”. I’ll always ask before deleting.', ['Open notes']],
  [/\b(add|create|make)\b.*\b(task|to-?do)\b/, 'Just tell me: “add task buy milk”. Or open Tasks and use the add button.', ['Open tasks']],
  [/\b(add|create|make|take|write|save)\b.*\bnote\b/, 'Say “take a note buy a charger”, or open Notes and tap the new note button.', ['Open notes']],
  [/\b(add|create|make|set)\b.*\breminder\b/, 'Say it with the time: “remind me to call mom tomorrow at 6 pm”. If you leave the time out, I’ll ask.'],
  [/\b(add|create|make|set)\b.*\balarm\b/, 'Say “set an alarm for 6 am” or “wake me up at 7 am”. It rings while the app is open.'],
  [/\bplay chess\b/, 'Say “let’s play chess” and I’ll set up the board. You move by tapping a piece and then a square, or by typing a move like e4.', ['Let’s play chess', 'Open lessons']],
  [/\b(change|switch|set)\b.*\b(theme|colou?r|dark|light)\b|\b(dark|light) mode\b/, 'Say “dark mode” or “light mode” and I’ll switch it. More colours and shapes are in Settings → Personalize.', ['Dark mode', 'Light mode']],
  [/\b(share|send)\b.*\b(file|photo|song|playlist|note|task)s?\b/, 'Open Share, tap Send, pick what to send, then show the QR code or code to the other phone. They scan it and accept.', ['Open share']],
  [/\b(lock|hide|protect)\b.*\b(page|app|notes|tasks)\b/, 'Go to Settings → Privacy lock, set a PIN, then choose which pages to lock. Fingerprint unlock is there too.', ['Open settings']],
  [/\b(add|save)\b.*\b(song|music)\b/, 'Open Music, tap Create & add, then paste the song link. The name fills in by itself. You can also paste the link to me here.', ['Open music']],
  [/\b(back ?up|export|save)\b.*\b(data|everything|app)\b/, 'Go to Settings → Your data → Export full backup. To bring it back later, use Restore from backup on the same page.', ['Open settings']],
]

const WHAT_IS: Record<string, string> = {
  reminder: 'A reminder is a message I show you at a time you choose. For example: “remind me to call mom at 6 pm”.',
  task: 'A task is something on your to-do list that you tick off when it’s done. For example: “add task buy milk”.',
  note: 'A note is text you want to keep. For example: “take a note college fees due Friday”.',
  alarm: 'An alarm rings at a time you choose, while the app is open. For example: “set an alarm for 6 am”.',
}

const NO_THANKS: [RegExp, string][] = [
  [/\b(play|start)\b.*\b(chess|sudoku|2048|a game|games?)\b/, 'Okay, no game. Anything else you’d like to do?'],
  [/\bremind me\b/, 'Okay, I won’t set a reminder.'],
  [/\b(add|create|make)\b.*\b(task|to-?do|note|reminder|alarm|event)\b/, 'Okay, I won’t add anything.'],
  [/\b(delete|remove|erase|clear|wipe)\b.*\b(notes?|tasks?|reminders?|history|everything)\b/, 'Don’t worry, I won’t delete anything.'],
  [/\b(switch|change|turn)\b.*\b(dark|light|theme)\b/, 'Okay, I’ll leave the theme as it is.'],
  [/\bplay (any |the )?(music|songs?)$/, 'Okay, no music.'],
]

/** “How do I …” about Hobbay itself, which is answered here. */
export const ownHowTo = (t: string) => HOW.some(([re]) => re.test(t.toLowerCase()))

export async function chatFlow(raw: string, now: Date, ctx: AgentContext, d: Deps): Promise<Reply | null> {
  const t = raw.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(/^whats\b/, "what's")
  if (/^[?!. ]+$/.test(t)) return say('I’m listening. What would you like to ask?', ['What can you do?'])
  const b = t.replace(/[?!.,]+/g, '').replace(/\s+/g, ' ').trim()
  const bare = b.replace(/^(hey |ok |okay |so |bobo )+/, '').replace(/( bro| bobo| da| please)+$/, '')

  // ---- "don't …"
  if (/^(please )?(i )?(do not|don'?t)\b/.test(bare) && !/don'?t (let me )?forget|do not (let me )?forget/.test(bare)) {
    const hit = NO_THANKS.find(([re]) => re.test(bare)); if (hit) return say(hit[1])
  }
  if (/^(my \w+|he|she|they|someone) (asked|told|wants|wanted) me to play\b/.test(bare)) return say('Sounds fun. Do you want to play a game with me now?', ['Let’s play chess', 'No thanks'])

  // ---- "how do I …", "what is a task"
  if (/^(how (do|can|should|would) i|how to|where do i|how does one)\b/.test(bare)) {
    const hit = HOW.find(([re]) => re.test(bare)); if (hit) return say(hit[1], hit[2])
  }
  { const m = /^what('s| is) an? (reminder|task|note|alarm)$/.exec(bare); if (m) return say(WHAT_IS[m[2]]) }
  if (/^can you delete (my )?(notes?|tasks?)$/.test(bare)) return say('Yes. Tell me which one, like “delete the note about college”. I’ll always ask you before anything is deleted.')

  // ---- theme, said on its own
  { const m = /^(dark|light)( mode| theme)?( on)?$/.exec(bare); if (m && (m[2] || m[3])) return d.exec('changeTheme', { theme: m[1] }, { source: d.source }) }
  if (/^is (dark|light) (mode|theme) on$/.test(bare)) {
    const dark = document.documentElement.dataset.theme === 'dark' || useApp.getState().settings.theme === 'dark'
    return say(dark ? 'Yes, you’re in dark mode.' : 'No, you’re in light mode right now.', [dark ? 'Light mode' : 'Dark mode'])
  }

  // ---- the clock and the calendar
  const fmt = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleDateString('en-GB', o)
  const full: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
  if (/^(what('s| is)? (the )?time( is it)?( now| right now)?|what time is it( now)?)$/.test(bare)) return say(`It’s ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()}.`)
  if (/^i need to know the time$/.test(bare)) return say(`It’s ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()}.`)
  if (/^(and )?(what('s| is)? )?(the |today'?s? )?date( today)?$|^what('s| is) today$/.test(bare)) return say(`Today is ${fmt(now, full)}.`)
  if (/^what (day|date) is (it )?tomorrow$|^what('s| is) tomorrow('s)? (day|date)$/.test(bare)) return say(`Tomorrow is ${fmt(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), full)}.`)
  if (/^(which|what) month is (it|this)$/.test(bare)) return say(`It’s ${fmt(now, { month: 'long' })}.`)
  if (/^(which|what) year is (it|this)$/.test(bare)) return say(`It’s ${now.getFullYear()}.`)
  if (/^how many days (until|till|to|for|left for) (the )?new year$/.test(bare)) {
    const n = Math.round((Date.UTC(now.getFullYear() + 1, 0, 1) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000)
    return say(`${plural(n, 'day')} until New Year’s Day.`)
  }
  { const m = /^what('s| is)? (\d+(?:\.\d+)?) ?(?:%|percent) of (\d+(?:\.\d+)?)$/.exec(t.replace(/[?!]+$/, '')); if (m) return say(`${m[2]}% of ${m[3]} = ${+((+m[2] * +m[3]) / 100).toFixed(4)}`) }

  // ---- questions about what is saved
  if (!usePA.getState().loaded) await usePA.getState().load()
  const pa = usePA.getState()
  if (/^(how many (tasks|to-?dos) (do i have|are (there|left|pending))|do i have any (tasks|to-?dos))( today| left)?$/.test(bare)) {
    if (lockedOf(['tasks']).length) return null
    const open = pa.tasks.filter((x) => !x.done)
    return say(open.length ? `You have ${plural(open.length, 'task')} to do:${names(open.map((x) => x.title))}` : 'You have no tasks to do right now. 🎉', open.length ? ['Show my tasks'] : ['Add a task'])
  }
  if (/^(how many notes (do i have|are there)|do i have any notes)$/.test(bare)) {
    if (lockedOf(['notes']).length) return null
    return say(pa.notes.length ? `You have ${plural(pa.notes.length, 'note')}:${names(pa.notes.map((x) => x.title || 'Untitled note'))}` : 'You don’t have any notes yet.', pa.notes.length ? ['Open notes'] : ['Take a note'])
  }
  if (/^(do i have any reminders|how many reminders( do i have)?|what reminders do i have)( today)?$/.test(bare)) return d.exec('listReminders', {}, { source: d.source })
  if (/^(what alarms do i have|how many alarms( do i have)?|do i have any alarms|show( me)?( my)? alarms|my alarms)$/.test(bare)) {
    const on = pa.alarms.filter((x) => x.enabled)
    return say(on.length ? `You have ${plural(on.length, 'alarm')}:${names(on.map((x) => `${clock(x.time)}${x.label ? ` — ${x.label}` : ''}`))}` : 'You have no alarms set.', on.length ? undefined : ['Set an alarm for 7 am'])
  }
  { const m = /^(?:what('s| is)?|anything) on (?:my )?(?:calendar|schedule)(?: for)? ?(today|tomorrow)?$|^am i free (today|tomorrow)$|^do i have anything (today|tomorrow)$/.exec(bare)
    if (m) {
      if (lockedOf(['calendar']).length) return null
      const which = m[2] || m[3] || m[4] || 'today'
      const key = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + (which === 'tomorrow' ? 1 : 0)))
      const list = pa.events.filter((e) => e.date === key).sort((a, c) => (a.start ?? '').localeCompare(c.start ?? ''))
      return say(list.length ? `You have ${plural(list.length, 'event')} ${which}:${names(list.map((e) => `${e.start ? `${clock(e.start)} — ` : ''}${e.title}`))}` : `There’s nothing on your calendar ${which}.`, ['Open calendar'])
    } }
  if (/^(how many songs do i have|what music do i have|what songs do i have)$/.test(bare)) {
    if (lockedOf(['music']).length) return null
    const songs = await musicLib.listTracks()
    return say(songs.length ? `You have ${plural(songs.length, 'song')}:${names(songs.map((x) => x.title))}` : 'Your music library is empty. Paste a song link and I’ll add it.', songs.length ? ['Play my music'] : ['Open music'])
  }
  if (/^who am i$/.test(bare)) { const n = useApp.getState().profile?.name; return say(n ? `You’re ${n}. 😊` : 'I don’t know your name yet. Tell me “my name is …” and I’ll remember it.') }
  if (/^what can (this|the) app do$/.test(bare)) return say(d.help)

  // ---- following on from the last answer
  if (/^(another( one)?|one more|again|more)$/.test(bare) && /pawn|programmers|computer i needed|rook|binary|bishop|udp joke|make this interesting|sql query/i.test(ctx.lastReply ?? '')) return say(pick(['Why did the bishop go to therapy? Too many issues with diagonal thinking.', 'I would tell you a UDP joke, but you might not get it.', 'My chess opponent said, “Let’s make this interesting.” So we stopped playing chess.', 'A SQL query walks into a bar, goes up to two tables and asks: “Can I join you?”']), ['Another one'])
  if (/^(tell me (a|another) (fun |random )?fact|(a )?fun fact|tell me something (interesting|cool|new)|another fact)$/.test(bare)) return say(pick(FACTS), ['Another fact', 'Tell me a joke'])
  if (ctx.lastTopic && /^(explain more|tell me more( about (it|that))?|more about (it|that)|give me an example|can you give an example|elaborate)$/.test(bare)) return d.search(ctx.lastTopic)
  if (/^(delete|remove) (it|that)$/.test(bare)) {
    const last = ctx.lastReply ?? ''
    // only what the last reply was actually about: "it" after talking about an alarm is not an older task
    if (ctx.lastTask && last.includes(ctx.lastTask.title)) return d.exec('deleteTask', { id: ctx.lastTask.id }, { source: d.source })
    if (ctx.lastNote && last.includes(ctx.lastNote.title)) return d.exec('deleteNote', { query: ctx.lastNote.title }, { source: d.source })
    if (/^delete/.test(bare) && (ctx.lastTask || ctx.lastNote) && !ctx.musicList) return say('Delete which one? Tell me its name, like “delete the note about college”.')
  }
  { const m = /^(?:actually|no|sorry)[, ]+(?:make it|change it to|i meant)\s+(.+)$/i.exec(raw.trim())
    if (m && ctx.lastTask && /^Added the task/.test(ctx.lastReply ?? '') && !/\b(today|tomorrow|tonight|am|pm|high|low)\b/i.test(m[1])) { const title = m[1].replace(/[.!]+$/, ''); return d.exec('updateTask', { id: ctx.lastTask.id, title: title[0].toUpperCase() + title.slice(1) }, { source: d.source }) } }

  // ---- plain conversation
  for (const [re, replies, chips] of TALK) if (re.test(bare)) return say(pick(replies), chips)
  return null
}
