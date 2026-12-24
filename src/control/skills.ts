/**
 * The typed action registry. Plans only ever contain `{ kind, params }`; each kind is defined here with its
 * validation, the page it needs, how it drives the real UI, and how it proves the result against stored state.
 */
import { getDb } from '@/db/db'
import { usePA } from '@/pa/store'
import { currentPath, go } from '@/agent/nav'
import { parseAmount, toMajor } from '@/budgets/logic'
import { checkPath, type ModuleId } from './allowlist'
import { NotFound, byLabel, byText, click, choose, pause, sleep, typeInto, waitFor } from './driver'
import type { Ctx, PlanStep } from './types'

export interface ActionDef {
  kind: string
  module: ModuleId | null
  label(p: Record<string, unknown>): string
  validate(p: Record<string, unknown>): string | null
  destructive?: boolean
  /** An action with its own permission, checked instead of the in-app Chromium Control switch. Returns why it may not run. */
  gate?(p: Record<string, unknown>): string | null
  /** The route this action works on. If the app is elsewhere, the executor navigates back before retrying. */
  page?(p: Record<string, unknown>): string
  /** Already done? Lets a retry (or a resume after a refresh) avoid doing it twice. */
  already?(ctx: Ctx, p: Record<string, unknown>): Promise<string | null>
  run(ctx: Ctx, p: Record<string, unknown>): Promise<string | void>
  /** Reads the stored state — not the screen — and returns what was found, or throws. */
  verify(ctx: Ctx, p: Record<string, unknown>): Promise<string>
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const since = (ctx: Ctx) => (ctx.plan.startedAt ?? ctx.plan.createdAt) - 50
async function poll<T>(ctx: Ctx, fn: () => Promise<T | null | undefined | false>, what: string, ms = 5000): Promise<T> { return waitFor(fn, ctx, what, ms, 120) }

const notesDb = async () => (await (await getDb()).getAll('notes'))
const tasksDb = async () => (await (await getDb()).getAll('tasks'))
const remindersDb = async () => (await (await getDb()).getAll('reminders'))

// ---------- navigation ----------
const navigate: ActionDef = {
  kind: 'navigate', module: null,
  label: (p) => `Open ${p.name ?? p.path}`,
  validate: (p) => { const v = checkPath(str(p.path)); return v.ok ? null : v.reason },
  async run(ctx, p) {
    ctx.border('navigating'); ctx.activity(`Opening ${p.name ?? p.path}`); ctx.micro?.(`Open ${p.name ?? p.path}`)
    await pause(ctx)
    if (!(await go(str(p.path)))) throw new NotFound(`Could not open ${p.path}.`)
    await pause(ctx)
  },
  async verify(_ctx, p) {
    const want = str(p.path).split(/[?#]/)[0]
    if (currentPath() !== want) throw new Error(`Expected to be on ${want} but Hobbay is on ${currentPath()}.`)
    return `Hobbay is showing ${want}`
  },
}

// ---------- notes ----------
const noteMatch = (n: { title: string; body: string }, p: Record<string, unknown>) => n.title.trim() === str(p.title) && n.body.trim() === str(p.body)
const notesCreate: ActionDef = {
  kind: 'notes.create', module: 'notes', page: () => '/notes',
  label: (p) => `Create note “${str(p.title) || str(p.body).slice(0, 40)}”`,
  validate: (p) => (str(p.title) || str(p.body) ? null : 'A note needs a title or some text.'),
  async already(ctx, p) { const n = (await notesDb()).find((x) => x.createdAt >= since(ctx) && noteMatch(x, p)); return n ? `Note already saved (${n.id.slice(0, 8)})` : null },
  async run(ctx, p) {
    ctx.activity('Creating a note')
    // a blank note started by an earlier attempt of this same run is reused instead of leaving a stray empty one
    const reuse = byLabel('Note body') && (await notesDb()).some((x) => x.createdAt >= since(ctx))
    if (!reuse) { ctx.micro?.('Press “New note”'); await click(await waitFor(() => byText('New note'), ctx, 'the New note button'), ctx) }
    const title = await waitFor(() => byLabel('Note title'), ctx, 'the note editor')
    ctx.activity('Typing the note')
    if (str(p.title)) { ctx.micro?.('Type the title'); await typeInto(title, str(p.title), ctx) }
    if (str(p.body)) ctx.micro?.('Type the note')
    if (str(p.body)) await typeInto(await waitFor(() => byLabel('Note body'), ctx, 'the note text'), str(p.body), ctx)
    ctx.border('saving'); ctx.activity('Saving'); ctx.micro?.('Wait for it to save')
    await sleep(520, ctx.signal)   // the editor saves a moment after typing stops
  },
  async verify(ctx, p) {
    ctx.border('verifying'); ctx.micro?.('Check it is stored in your notes')
    const n = await poll(ctx, async () => (await notesDb()).find((x) => x.createdAt >= since(ctx) && noteMatch(x, p)), 'the note to be saved')
    return `Saved note “${n.title || n.body.slice(0, 40)}” in your notes`
  },
}
const notesDelete: ActionDef = {
  kind: 'notes.delete', module: 'notes', page: () => '/notes', destructive: true,
  label: (p) => `Delete note “${str(p.title)}”`,
  validate: (p) => (str(p.title) ? null : 'Which note should be deleted?'),
  async run(ctx, p) {
    const hits = (await notesDb()).filter((n) => n.title.trim().toLowerCase() === str(p.title).toLowerCase())
    if (hits.length === 0) throw new Error(`There is no note titled “${str(p.title)}”.`)
    if (hits.length > 1) throw new Error(`${hits.length} notes are titled “${str(p.title)}”, so I won't guess which to delete.`)
    ctx.activity('Opening the note'); ctx.micro?.('Open the note')
    const row = await waitFor(() => [...document.querySelectorAll<HTMLElement>('ul[aria-label="Notes"] button')].find((b) => b.textContent?.toLowerCase().includes(str(p.title).toLowerCase())), ctx, 'the note in the list')
    await click(row, ctx)
    ctx.micro?.('Press Delete')
    await click(await waitFor(() => byText('Delete', document.querySelector('main') ?? document), ctx, 'the Delete button'), ctx)
    ctx.micro?.('Confirm the deletion')
    const dlg = await waitFor(() => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Delete this note?"]'), ctx, 'the delete confirmation')
    await click(byText('Delete', dlg), ctx, 'saving')
    ;(p as { _id?: string })._id = hits[0].id
  },
  async verify(ctx, p) {
    ctx.border('verifying')
    const id = (p as { _id?: string })._id
    await poll(ctx, async () => !(await notesDb()).some((n) => n.id === id), 'the note to be removed')
    return `Deleted note “${str(p.title)}”`
  },
}

// ---------- tasks ----------
const taskMatch = (t: { title: string }, p: Record<string, unknown>) => t.title.trim() === str(p.title)
const tasksCreate: ActionDef = {
  kind: 'tasks.create', module: 'tasks', page: () => '/tasks',
  label: (p) => `Add task “${str(p.title)}”`,
  validate: (p) => (str(p.title) ? null : 'A task needs a title.'),
  async already(ctx, p) { const t = (await tasksDb()).find((x) => x.createdAt >= since(ctx) && taskMatch(x, p)); return t ? 'Task already added' : null },
  async run(ctx, p) {
    ctx.activity('Adding a task')
    if (!byLabel('Task title')) { ctx.micro?.('Press “New task”'); await click(await waitFor(() => byText('New task'), ctx, 'the New task button'), ctx) }
    ctx.micro?.('Type the task')
    await typeInto(await waitFor(() => byLabel('Task title'), ctx, 'the task form'), str(p.title), ctx)
    await pause(ctx)
    ctx.micro?.('Press “Add task”')
    await click(await waitFor(() => byText('Add task'), ctx, 'the Add task button'), ctx, 'saving')
  },
  async verify(ctx, p) {
    ctx.border('verifying'); ctx.micro?.('Check it is stored in your tasks')
    await poll(ctx, async () => (await tasksDb()).find((x) => x.createdAt >= since(ctx) && taskMatch(x, p)), 'the task to be saved')
    return `Saved task “${str(p.title)}”`
  },
}
const tasksComplete: ActionDef = {
  kind: 'tasks.complete', module: 'tasks', page: () => '/tasks',
  label: (p) => `Complete task “${str(p.title)}”`,
  validate: (p) => (str(p.title) ? null : 'Which task?'),
  async run(ctx, p) {
    const open = (await tasksDb()).filter((t) => !t.done && t.title.trim().toLowerCase() === str(p.title).toLowerCase())
    if (open.length === 0) throw new Error(`There is no open task titled “${str(p.title)}”.`)
    if (open.length > 1) throw new Error(`${open.length} open tasks are titled “${str(p.title)}”, so I won't guess.`)
    ;(p as { _id?: string })._id = open[0].id
    ctx.micro?.('Tick the task')
    await click(await waitFor(() => byLabel(`Complete: ${open[0].title}`), ctx, 'the task checkbox'), ctx, 'saving')
  },
  async verify(ctx, p) {
    ctx.border('verifying')
    const id = (p as { _id?: string })._id
    await poll(ctx, async () => (await tasksDb()).find((t) => t.id === id && t.done), 'the task to be marked done')
    return `Task “${str(p.title)}” is done`
  },
}

// ---------- reminders ----------
const localInput = (ms: number) => { const d = new Date(ms); const z = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}` }
const remindersCreate: ActionDef = {
  kind: 'reminders.create', module: 'reminders', page: () => '/',
  label: (p) => `Add reminder “${str(p.title)}”`,
  validate: (p) => (!str(p.title) ? 'A reminder needs text.' : p.at !== undefined && !(Number(p.at) > 0) ? 'That reminder time is not valid.' : null),
  async already(ctx, p) { const r = (await remindersDb()).find((x) => x.createdAt >= since(ctx) && x.title.trim() === str(p.title)); return r ? 'Reminder already added' : null },
  async run(ctx, p) {
    ctx.activity('Adding a reminder')
    if (!byLabel('Reminder title')) { ctx.micro?.('Open the reminder form'); await click(await waitFor(() => byText('Reminder'), ctx, 'the Reminder shortcut'), ctx) }
    ctx.micro?.('Type what to remember')
    await typeInto(await waitFor(() => byLabel('Reminder title'), ctx, 'the reminder form'), str(p.title), ctx)
    if (p.at !== undefined) ctx.micro?.('Set the time')
    if (p.at !== undefined) await choose(byLabel('Reminder time'), localInput(Number(p.at)), ctx)
    await pause(ctx)
    ctx.micro?.('Press “Add reminder”')
    await click(await waitFor(() => byText('Add reminder'), ctx, 'the Add reminder button'), ctx, 'saving')
  },
  async verify(ctx, p) {
    ctx.border('verifying')
    const r = await poll(ctx, async () => (await remindersDb()).find((x) => x.createdAt >= since(ctx) && x.title.trim() === str(p.title)), 'the reminder to be saved')
    return `Saved reminder “${r.title}” for ${new Date(r.at).toLocaleString()}`
  },
}

// ---------- focus ----------
const focusStart: ActionDef = {
  kind: 'focus.start', module: 'focus', page: () => '/',
  label: (p) => `Start a ${p.minutes}-minute focus session`,
  validate: (p) => (Number(p.minutes) >= 1 && Number(p.minutes) <= 240 ? null : 'Focus sessions run 1 to 240 minutes.'),
  async already() { return usePA.getState().active ? 'A focus session is already running' : null },
  async run(ctx, p) {
    ctx.activity('Starting a focus session')
    if (!byLabel('Focus label')) { ctx.micro?.('Open the focus panel'); await click(await waitFor(() => byText('Focus'), ctx, 'the Focus shortcut'), ctx) }
    await waitFor(() => byLabel('Focus label'), ctx, 'the focus panel')
    const chip = byText(`${p.minutes} min`, document, '[role=radio]')
    if (chip) { ctx.micro?.(`Choose ${p.minutes} minutes`); await click(chip, ctx) }
    ctx.micro?.('Press Start')
    await click(await waitFor(() => byText(new RegExp(`^Start \\d+-minute focus$`)), ctx, 'the Start button'), ctx, 'saving')
  },
  async verify(ctx, p) {
    ctx.border('verifying')
    const a = await poll(ctx, async () => usePA.getState().active, 'the focus timer to start')
    if (Math.round(a.plannedMs / 60000) !== Number(p.minutes)) throw new Error(`The timer started for ${Math.round(a.plannedMs / 60000)} minutes, not ${p.minutes}.`)
    return `Focus timer is running for ${p.minutes} minutes`
  },
}

// ---------- budgets ----------
const budgetCreate: ActionDef = {
  kind: 'budgets.create', module: 'budgets', page: () => '/notes',
  label: (p) => `Create budget “${str(p.title)}”`,
  validate: (p) => (!str(p.title) ? 'A budget needs a title.' : p.total !== undefined && parseAmount(String(p.total)) === null ? 'That budget amount is not valid.' : null),
  async already(ctx, p) { const b = (await (await getDb()).getAll('budgets')).find((x) => x.createdAt >= since(ctx) && x.title === str(p.title)); return b ? 'Budget already created' : null },
  async run(ctx, p) {
    ctx.activity('Creating a budget')
    if (!byLabel('Budget title')) {
      if (!byText('New budget')) await click(await waitFor(() => byText('Budget', document, '[role=radio]'), ctx, 'the Budget tab'), ctx)
      await click(await waitFor(() => byText('New budget'), ctx, 'the New budget button'), ctx)
    }
    ctx.micro?.('Type the title')
    await typeInto(await waitFor(() => byLabel('Budget title'), ctx, 'the budget form'), str(p.title), ctx)
    if (p.total !== undefined) ctx.micro?.('Type the total')
    if (p.total !== undefined) await typeInto(byLabel('Total amount'), String(p.total), ctx)
    await pause(ctx)
    ctx.micro?.('Press “Create budget”')
    await click(await waitFor(() => byText('Create budget'), ctx, 'the Create budget button'), ctx, 'saving')
  },
  async verify(ctx, p) {
    ctx.border('verifying')
    const b = await poll(ctx, async () => (await (await getDb()).getAll('budgets')).find((x) => x.createdAt >= since(ctx) && x.title === str(p.title)), 'the budget to be saved')
    if (p.total !== undefined) { const want = parseAmount(String(p.total), b.currency); if (want !== null && b.total !== want) throw new Error(`The budget was saved with a total of ${toMajor(b.total, b.currency)}, not ${p.total}.`) }
    return `Saved budget “${b.title}”${b.total ? ` with a total of ${toMajor(b.total, b.currency)} ${b.currency}` : ''}`
  },
}

export const REGISTRY: Record<string, ActionDef> = {}
for (const a of [navigate, notesCreate, notesDelete, tasksCreate, tasksComplete, remindersCreate, focusStart, budgetCreate]) REGISTRY[a.kind] = a
export const registerAction = (a: ActionDef) => { REGISTRY[a.kind] = a }

export const stepLabel = (s: Pick<PlanStep, 'kind' | 'params'>) => REGISTRY[s.kind]?.label(s.params) ?? s.kind
