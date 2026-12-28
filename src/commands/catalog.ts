/**
 * The command catalogue: every action the person can give a spoken or typed trigger to. Each entry is tied to a real
 * capability — a registry action, the navigator, Bobo Control — and is only offered when that capability exists.
 * Anything in the Action Registry that no curated entry claims is discovered automatically (category "Other modules").
 */
import type { z } from 'zod'
import { ACTIONS } from '@/agent/actions/registry'

export type Category = 'Bobo control' | 'Navigation' | 'Notes' | 'Tasks' | 'Budget' | 'Music' | 'Games' | 'Streaming' | 'Automation' | 'Other modules'
export const CATEGORIES: Category[] = ['Bobo control', 'Navigation', 'Notes', 'Tasks', 'Budget', 'Music', 'Games', 'Streaming', 'Automation', 'Other modules']

type Params = Record<string, unknown>
type Ask = { ask: string }
export type Run =
  | { kind: 'action'; action: string; params: (rest: string) => Params | Ask }
  | { kind: 'say'; say: (rest: string) => string; ask?: string }              // rewritten, then handed to Bobo's normal understanding
  | { kind: 'control'; op: 'enable' | 'disable' | 'start' | 'stop' | 'pause' | 'resume' }
  | { kind: 'chess'; side: 'w' | 'b' }

export interface CommandDef {
  id: string
  category: Category
  name: string
  description: string
  /** What already works with no setup. Shown for reference. */
  default: string
  /** Registry actions this needs. All must exist for the command to be offered. */
  needs: string[]
  /** The registry calls this command stands for, so switching it off really blocks them (params narrow shared ones like navigateTo). */
  blocks: { action: string; match?: (p: Params) => boolean }[]
  run: Run
  /** The default phrase is also matched here (other defaults are understood by Bobo's existing language engine). */
  engineDefault?: boolean
  destination?: string
  takes?: string
  discovered?: boolean
}

const path = (p: Params) => String(p.path ?? '').split('?')[0]
const budgetTab = (p: Params) => String(p.path ?? '').includes('tab=budget')
const needRest = (ask: string, f: (r: string) => Params | Ask) => (r: string) => (r.trim() ? f(r.trim()) : { ask })
const none = () => ({})

function nav(id: string, name: string, def: string, to: string, match: (p: Params) => boolean): CommandDef {
  return { id, category: 'Navigation', name, description: `Go to ${name.replace(/^Open /, '')}.`, default: def, needs: ['navigateTo'], blocks: [{ action: 'navigateTo', match }], run: { kind: 'action', action: 'navigateTo', params: () => ({ path: to }) }, destination: to }
}
const ctl = (id: string, name: string, description: string, def: string, op: Extract<Run, { kind: 'control' }>['op']): CommandDef => ({
  id: 'control.' + id, category: 'Bobo control', name, description, default: def, needs: [], blocks: [], run: { kind: 'control', op }, engineDefault: true,
  destination: 'Settings → Bobo Control', takes: op === 'start' ? 'a task to do straight after, e.g. “create a note about shopping”' : undefined,
})
const cmd = (c: Omit<CommandDef, 'blocks'> & { blocks?: CommandDef['blocks'] }): CommandDef => ({ blocks: [], ...c })

const CURATED: CommandDef[] = [
  ctl('start', 'Start controlled session', 'Turn Bobo Control on and start a session. Anything you say after the phrase is then done on screen.', 'use bobo control', 'start'),
  ctl('enable', 'Enable Bobo Control', 'Switch Bobo Control on in Settings.', 'enable bobo control', 'enable'),
  ctl('disable', 'Disable Bobo Control', 'Switch Bobo Control off (stops anything running first).', 'disable bobo control', 'disable'),
  ctl('stop', 'Stop controlled session', 'Stop what Bobo is doing on screen right now.', 'stop bobo control', 'stop'),
  ctl('pause', 'Pause automation', 'Pause the run in progress.', 'pause bobo control', 'pause'),
  ctl('resume', 'Resume automation', 'Carry on a paused run.', 'resume bobo control', 'resume'),

  nav('nav.home', 'Open Home', 'open home', '/', (p) => path(p) === '/'),
  nav('nav.notes', 'Open Notes', 'open notes', '/notes', (p) => path(p) === '/notes' && !budgetTab(p)),
  nav('nav.tasks', 'Open Tasks', 'open tasks', '/tasks', (p) => path(p) === '/tasks'),
  nav('nav.budget', 'Open Budget', 'open budget', '/notes?tab=budget', (p) => path(p) === '/notes' && budgetTab(p)),
  nav('nav.music', 'Open Music', 'open music', '/music', (p) => path(p) === '/music'),
  nav('nav.games', 'Open Games', 'open games', '/hub', (p) => path(p) === '/hub'),
  cmd({ id: 'nav.streaming', category: 'Navigation', name: 'Open Streaming', description: 'Open the Streaming page.', default: 'open streaming', needs: ['openStreaming'], blocks: [{ action: 'openStreaming' }, { action: 'navigateTo', match: (p) => path(p) === '/streaming' }], run: { kind: 'action', action: 'openStreaming', params: none }, destination: '/streaming' }),
  nav('nav.browser', 'Open Browser', 'open browser', '/browser', (p) => path(p) === '/browser'),
  nav('nav.nutrition', 'Open Nutrition', 'open nutrition', '/nutrition', (p) => path(p) === '/nutrition'),
  nav('nav.drive', 'Open Driving Mode', 'open driving mode', '/drive', (p) => path(p) === '/drive'),
  nav('nav.cloud', 'Open Cloud', 'open cloud', '/cloud', (p) => path(p) === '/cloud'),
  nav('nav.settings', 'Open Settings', 'open settings', '/settings', (p) => path(p) === '/settings'),
  nav('nav.progress', 'Open Progress', 'open progress', '/progress', (p) => path(p) === '/progress'),

  cmd({ id: 'notes.create', category: 'Notes', name: 'Create note', description: 'Write a new note.', default: 'create a note', needs: ['createNote'], blocks: [{ action: 'createNote' }], run: { kind: 'say', say: (r) => `create a note: ${r}`, ask: 'What should the note say?' }, destination: '/notes', takes: 'the note text' }),
  cmd({ id: 'notes.edit', category: 'Notes', name: 'Edit note', description: 'Add text to an existing note. Say which note, a colon, then what to add.', default: 'edit note', needs: ['updateNote'], blocks: [{ action: 'updateNote' }], run: { kind: 'action', action: 'updateNote', params: needRest('Which note, and what should I add? For example “Shopping: add milk”.', (r) => { const m = /^(.+?)\s*(?::|\badd\b|\bappend\b)\s*(.+)$/i.exec(r); return m ? { query: m[1].trim(), append: m[2].trim() } : { ask: 'Say it as “<note name>: <text to add>”.' } }) }, destination: '/notes', takes: '“note name: text to add”' }),
  cmd({ id: 'notes.search', category: 'Notes', name: 'Search notes', description: 'Find notes that mention something.', default: 'search notes', needs: ['searchNotes'], blocks: [{ action: 'searchNotes', match: (p) => !!String(p.query ?? '').trim() }], run: { kind: 'action', action: 'searchNotes', params: needRest('What should I search your notes for?', (r) => ({ query: r })) }, destination: '/notes', takes: 'what to look for' }),
  cmd({ id: 'notes.delete', category: 'Notes', name: 'Delete note', description: 'Delete a note. Always asks you to confirm first.', default: 'delete note', needs: ['deleteNote'], blocks: [{ action: 'deleteNote' }], run: { kind: 'action', action: 'deleteNote', params: needRest('Which note should I delete?', (r) => ({ query: r })) }, destination: '/notes', takes: 'the note name' }),
  cmd({ id: 'notes.show', category: 'Notes', name: 'Show notes', description: 'List your notes.', default: 'show my notes', needs: ['searchNotes'], blocks: [{ action: 'searchNotes', match: (p) => !String(p.query ?? '').trim() }], run: { kind: 'action', action: 'searchNotes', params: () => ({ query: '' }) }, destination: '/notes' }),

  cmd({ id: 'tasks.create', category: 'Tasks', name: 'Create task', description: 'Add a task.', default: 'add a task', needs: ['createTask'], blocks: [{ action: 'createTask' }], run: { kind: 'say', say: (r) => `add a task: ${r}`, ask: 'What is the task?' }, destination: '/tasks', takes: 'the task, and optionally when' }),
  cmd({ id: 'tasks.edit', category: 'Tasks', name: 'Edit task', description: 'Rename a task. Say which task, a colon, then the new title.', default: 'edit task', needs: ['updateTask'], blocks: [{ action: 'updateTask' }], run: { kind: 'action', action: 'updateTask', params: needRest('Which task, and what should it say now? For example “call mom: call dad”.', (r) => { const m = /^(.+?)\s*:\s*(.+)$/.exec(r); return m ? { query: m[1].trim(), title: m[2].trim() } : { ask: 'Say it as “<task>: <new title>”.' } }) }, destination: '/tasks', takes: '“task: new title”' }),
  cmd({ id: 'tasks.complete', category: 'Tasks', name: 'Complete task', description: 'Tick a task off.', default: 'complete task', needs: ['completeTask'], blocks: [{ action: 'completeTask' }], run: { kind: 'action', action: 'completeTask', params: needRest('Which task did you finish?', (r) => ({ query: r })) }, destination: '/tasks', takes: 'the task name' }),
  cmd({ id: 'tasks.delete', category: 'Tasks', name: 'Delete task', description: 'Delete a task. Always asks you to confirm first.', default: 'delete task', needs: ['deleteTask'], blocks: [{ action: 'deleteTask' }], run: { kind: 'action', action: 'deleteTask', params: needRest('Which task should I delete?', (r) => ({ query: r })) }, destination: '/tasks', takes: 'the task name' }),
  cmd({ id: 'tasks.pending', category: 'Tasks', name: 'Show pending tasks', description: 'List what is still to do.', default: 'show my tasks', needs: ['searchTasks'], blocks: [{ action: 'searchTasks', match: (p) => (p.filter ?? 'pending') !== 'done' }], run: { kind: 'action', action: 'searchTasks', params: () => ({ filter: 'pending' }) }, destination: '/tasks' }),
  cmd({ id: 'tasks.completed', category: 'Tasks', name: 'Show completed tasks', description: 'List what you have finished.', default: 'show completed tasks', needs: ['searchTasks'], blocks: [{ action: 'searchTasks', match: (p) => p.filter === 'done' }], run: { kind: 'action', action: 'searchTasks', params: () => ({ filter: 'done' }) }, destination: '/tasks' }),

  cmd({ id: 'budget.create', category: 'Budget', name: 'Create budget', description: 'Start a budget.', default: 'create a budget', needs: ['createBudget'], blocks: [{ action: 'createBudget' }], run: { kind: 'say', say: (r) => `create a budget ${r}`, ask: 'What is the budget for, and how much?' }, destination: '/notes?tab=budget', takes: 'title and amount' }),
  cmd({ id: 'budget.category', category: 'Budget', name: 'Add category', description: 'Add a spending category.', default: 'add a category', needs: ['addBudgetCategory'], blocks: [{ action: 'addBudgetCategory' }], run: { kind: 'say', say: (r) => `add a ${r} category`, ask: 'What should the category be called?' }, destination: '/notes?tab=budget', takes: 'the category name' }),
  cmd({ id: 'budget.expense', category: 'Budget', name: 'Add expense', description: 'Record something spent.', default: 'add expense', needs: ['addBudgetExpense'], blocks: [{ action: 'addBudgetExpense' }, { action: 'addBudgetExpenseItems' }], run: { kind: 'say', say: (r) => `add expense ${r}`, ask: 'What was it, and how much?' }, destination: '/notes?tab=budget', takes: 'what and how much' }),
  cmd({ id: 'budget.payment', category: 'Budget', name: 'Record payment', description: 'Record a contribution someone paid into the budget.', default: 'record a payment', needs: ['recordBudgetPayment'], blocks: [{ action: 'recordBudgetPayment' }], run: { kind: 'say', say: (r) => `record a payment ${r}`, ask: 'Who paid, and how much?' }, destination: '/notes?tab=budget', takes: 'who and how much' }),
  cmd({ id: 'budget.reimburse', category: 'Budget', name: 'Record reimbursement', description: 'Record one person paying another back.', default: 'record a reimbursement', needs: ['recordBudgetSettlement'], blocks: [{ action: 'recordBudgetSettlement' }], run: { kind: 'say', say: (r) => `record a reimbursement ${r}`, ask: 'Who paid whom back, and how much?' }, destination: '/notes?tab=budget', takes: 'who paid whom, and how much' }),
  cmd({ id: 'budget.balances', category: 'Budget', name: 'Show balances', description: 'Totals: collected, spent and what is left.', default: 'show balances', needs: ['getBudgetStatus'], blocks: [{ action: 'getBudgetStatus', match: (p) => p.what === 'summary' }], run: { kind: 'action', action: 'getBudgetStatus', params: () => ({ what: 'summary' }) }, destination: '/notes?tab=budget' }),
  cmd({ id: 'budget.owes', category: 'Budget', name: 'Show who owes whom', description: 'Each person’s balance and the simplest repayments.', default: 'who owes whom', needs: ['getBudgetStatus'], blocks: [{ action: 'getBudgetStatus', match: (p) => p.what === 'balances' }], run: { kind: 'action', action: 'getBudgetStatus', params: () => ({ what: 'balances' }) }, destination: '/notes?tab=budget' }),

  cmd({ id: 'music.play', category: 'Music', name: 'Play music', description: 'Play your music, or search for something to play.', default: 'play music', needs: ['playMusic'], blocks: [{ action: 'playMusic' }], run: { kind: 'action', action: 'playMusic', params: (r) => (r.trim() ? { mode: 'search', query: r.trim() } : { mode: 'all' }) }, destination: '/music', takes: 'optionally a song, singer or mood' }),
  cmd({ id: 'music.pause', category: 'Music', name: 'Pause music', description: 'Pause the song.', default: 'pause the music', needs: ['pauseMusic'], blocks: [{ action: 'pauseMusic' }], run: { kind: 'action', action: 'pauseMusic', params: none } }),
  cmd({ id: 'music.resume', category: 'Music', name: 'Resume music', description: 'Carry on playing.', default: 'resume the music', needs: ['resumeMusic'], blocks: [{ action: 'resumeMusic' }], run: { kind: 'action', action: 'resumeMusic', params: none } }),
  cmd({ id: 'music.stop', category: 'Music', name: 'Stop music', description: 'Stop playback.', default: 'stop the music', needs: ['stopMusic'], blocks: [{ action: 'stopMusic' }], run: { kind: 'action', action: 'stopMusic', params: none } }),
  cmd({ id: 'music.next', category: 'Music', name: 'Next track', description: 'Skip to the next song.', default: 'next song', needs: ['nextTrack'], blocks: [{ action: 'nextTrack' }], run: { kind: 'action', action: 'nextTrack', params: none } }),
  cmd({ id: 'music.previous', category: 'Music', name: 'Previous track', description: 'Go back a song.', default: 'previous song', needs: ['previousTrack'], blocks: [{ action: 'previousTrack' }], run: { kind: 'action', action: 'previousTrack', params: none } }),
  cmd({ id: 'music.mood', category: 'Music', name: 'Change mood', description: 'Switch the music to another mood without restarting the song.', default: 'change the mood', needs: ['setMusicMood'], blocks: [{ action: 'setMusicMood' }], run: { kind: 'say', say: (r) => `play ${r} songs`, ask: 'Which mood — for example calm, happy or energetic?' }, destination: '/music', takes: 'the mood' }),
  cmd({ id: 'music.artist', category: 'Music', name: 'Play artist radio', description: 'Play songs by one singer or composer from your library.', default: 'play songs by', needs: ['playMusic'], run: { kind: 'action', action: 'playMusic', params: needRest('Which singer or composer?', (r) => ({ mode: 'search', query: r })) }, destination: '/music', takes: 'the artist' }),

  cmd({ id: 'games.open_chess', category: 'Games', name: 'Open chess', description: 'Open the chess page.', default: 'open chess', needs: ['navigateTo'], blocks: [{ action: 'navigateTo', match: (p) => path(p) === '/play' }], run: { kind: 'action', action: 'navigateTo', params: () => ({ path: '/play' }) }, destination: '/play' }),
  cmd({ id: 'games.start_chess', category: 'Games', name: 'Start chess', description: 'Start a game against the chess AI, where you play.', default: 'start chess', needs: ['startChessMatch'], blocks: [{ action: 'startChessMatch' }], run: { kind: 'action', action: 'startChessMatch', params: none }, destination: '/play' }),
  cmd({ id: 'games.bobo_white', category: 'Games', name: 'Play as White', description: 'Bobo plays White against the chess AI on the real board (needs Bobo Control).', default: 'act as white', needs: [], run: { kind: 'chess', side: 'w' }, engineDefault: true, destination: '/play', takes: 'optionally a level, e.g. “expert”' }),
  cmd({ id: 'games.bobo_black', category: 'Games', name: 'Play as Black', description: 'Bobo plays Black against the chess AI on the real board (needs Bobo Control).', default: 'act as black', needs: [], run: { kind: 'chess', side: 'b' }, engineDefault: true, destination: '/play', takes: 'optionally a level, e.g. “expert”' }),
  cmd({ id: 'games.chess_pause', category: 'Games', name: 'Pause autonomous chess', description: 'Pause Bobo’s chess game.', default: 'pause chess', needs: [], run: { kind: 'control', op: 'pause' }, engineDefault: true }),
  cmd({ id: 'games.chess_resume', category: 'Games', name: 'Resume autonomous chess', description: 'Let Bobo carry on playing.', default: 'resume chess', needs: [], run: { kind: 'control', op: 'resume' }, engineDefault: true }),
  cmd({ id: 'games.chess_stop', category: 'Games', name: 'Stop autonomous chess', description: 'Stop Bobo’s chess game.', default: 'stop playing chess', needs: [], run: { kind: 'control', op: 'stop' }, engineDefault: true }),

  cmd({ id: 'stream.search', category: 'Streaming', name: 'Search videos', description: 'Search YouTube for a movie, serial or video.', default: 'search videos', needs: ['findStreamingVideos'], blocks: [{ action: 'findStreamingVideos' }, { action: 'searchStreamingLibrary' }], run: { kind: 'action', action: 'findStreamingVideos', params: needRest('What should I search for?', (r) => ({ query: r })) }, destination: '/streaming', takes: 'what to look for' }),
  cmd({ id: 'stream.play', category: 'Streaming', name: 'Play video', description: 'Play a saved video.', default: 'play video', needs: ['playStreamingVideo'], blocks: [{ action: 'playStreamingVideo' }], run: { kind: 'action', action: 'playStreamingVideo', params: needRest('Which video?', (r) => (/^\d+$/.test(r) ? { number: Number(r) } : { query: r })) }, destination: '/streaming', takes: 'the video name or its number' }),
  cmd({ id: 'stream.pause', category: 'Streaming', name: 'Pause video', description: 'Pause the video.', default: 'pause the video', needs: ['pauseStreamingVideo'], blocks: [{ action: 'pauseStreamingVideo' }], run: { kind: 'action', action: 'pauseStreamingVideo', params: none } }),
  cmd({ id: 'stream.resume', category: 'Streaming', name: 'Resume video', description: 'Carry on watching.', default: 'resume the video', needs: ['resumeStreamingVideo'], blocks: [{ action: 'resumeStreamingVideo' }], run: { kind: 'action', action: 'resumeStreamingVideo', params: none } }),
  cmd({ id: 'stream.continue', category: 'Streaming', name: 'Continue watching', description: 'Pick up an unfinished video.', default: 'continue watching', needs: ['continueWatching'], blocks: [{ action: 'continueWatching' }], run: { kind: 'action', action: 'continueWatching', params: none }, destination: '/streaming' }),

  cmd({ id: 'auto.create', category: 'Automation', name: 'Create automation', description: 'Describe a routine and Bobo builds it (you confirm it before it is switched on).', default: 'create an automation', needs: ['createWorkflow'], blocks: [{ action: 'createWorkflow' }, { action: 'saveWorkflowDraft' }], run: { kind: 'say', say: (r) => `create an automation ${r}`, ask: 'What should the automation do, and when?' }, destination: '/workflows', takes: 'what it should do and when' }),
  cmd({ id: 'auto.run', category: 'Automation', name: 'Run automation', description: 'Run one of your automations now.', default: 'run automation', needs: ['runWorkflow'], blocks: [{ action: 'runWorkflow' }], run: { kind: 'action', action: 'runWorkflow', params: needRest('Which automation?', (r) => ({ query: r })) }, destination: '/workflows', takes: 'the automation name' }),
  cmd({ id: 'auto.pause', category: 'Automation', name: 'Pause automations', description: 'Pause every automation at once.', default: 'pause automations', needs: ['pauseAllWorkflows'], blocks: [{ action: 'pauseAllWorkflows', match: (p) => p.paused === true }], run: { kind: 'action', action: 'pauseAllWorkflows', params: () => ({ paused: true }) }, destination: '/workflows' }),
  cmd({ id: 'auto.resume', category: 'Automation', name: 'Resume automations', description: 'Let paused automations run again.', default: 'resume automations', needs: ['pauseAllWorkflows'], blocks: [{ action: 'pauseAllWorkflows', match: (p) => p.paused === false }], run: { kind: 'action', action: 'pauseAllWorkflows', params: () => ({ paused: false }) }, destination: '/workflows' }),
  cmd({ id: 'auto.stop', category: 'Automation', name: 'Stop automation', description: 'Stop the run in progress for an automation.', default: 'stop automation', needs: ['cancelWorkflow'], blocks: [{ action: 'cancelWorkflow' }], run: { kind: 'action', action: 'cancelWorkflow', params: needRest('Which automation?', (r) => ({ query: r })) }, destination: '/workflows', takes: 'the automation name' }),
  cmd({ id: 'auto.history', category: 'Automation', name: 'Show automation history', description: 'Details and recent runs of one automation.', default: 'automation history', needs: ['getWorkflowStatus'], blocks: [{ action: 'getWorkflowStatus' }], run: { kind: 'action', action: 'getWorkflowStatus', params: needRest('Which automation?', (r) => ({ query: r })) }, destination: '/workflows', takes: 'the automation name' }),
]

const claimed = () => new Set(CURATED.flatMap((c) => [...c.needs, ...c.blocks.map((b) => b.action)]))
/** Plumbing that is not something a person triggers by phrase. */
const INTERNAL = new Set(['postAssistantMessage', 'declineMissingTracks', 'addMissingTracks', 'enableFetchThen', 'askToReschedule', 'analyseAvailableTracks'])
const humanise = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())

/** Required top-level keys of an action's schema: what a generic phrase would have to supply. */
export function requiredKeys(schema: z.ZodType): { keys: string[]; strings: string[] } {
  let s: unknown = schema
  for (let i = 0; i < 5 && s && typeof s === 'object'; i++) {
    const d = (s as { _def?: { schema?: unknown } })._def
    if (d?.schema) s = d.schema; else break
  }
  const shape = (s as { shape?: Record<string, { isOptional?: () => boolean; _def?: { typeName?: string; type?: string }; def?: { type?: string } }> })?.shape
  if (!shape) return { keys: [], strings: [] }
  const keys = Object.keys(shape).filter((k) => !shape[k].isOptional?.())
  return { keys, strings: keys.filter((k) => (shape[k]._def?.typeName === 'ZodString' || shape[k]._def?.type === 'string' || shape[k].def?.type === 'string')) }
}

/** Whatever the registry offers that no curated entry covers becomes a generic command, so new capabilities appear on their own. */
function discovered(): CommandDef[] {
  const taken = claimed()
  return Object.values(ACTIONS).filter((a) => !taken.has(a.name) && !INTERNAL.has(a.name)).map((a) => {
    const req = requiredKeys(a.schema)
    const oneString = req.keys.length === 1 && req.strings.length === 1
    return {
      id: 'action:' + a.name, category: 'Other modules' as Category, name: humanise(a.name), description: a.description, default: '', needs: [a.name], blocks: [{ action: a.name }], discovered: true,
      takes: req.keys.length === 0 ? undefined : oneString ? 'the ' + req.strings[0] : 'several details',
      run: { kind: 'action' as const, action: a.name, params: (r: string): Params | Ask => (req.keys.length === 0 ? {} : oneString ? (r.trim() ? { [req.strings[0]]: r.trim() } : { ask: `What is the ${req.strings[0]}?` }) : { ask: `“${humanise(a.name)}” needs ${req.keys.join(', ')} — say it in a full sentence instead.` }) },
    }
  })
}

let cache: CommandDef[] | null = null
/** Every command that is really implemented right now. */
export function commands(): CommandDef[] {
  if (!cache) cache = [...CURATED.filter((c) => c.needs.every((n) => ACTIONS[n])), ...discovered()]
  return cache
}
export const commandById = (id: string) => commands().find((c) => c.id === id)
export const resetCatalogCache = () => { cache = null }
