import { usageOf, usageOver } from '@/lib/apiUsage'
import { z } from 'zod'
import { getDaily, listDaily, listGames, dayKey } from '@/db/db'
import { listRuns as listGameRuns, listStats } from '@/db/games'
import { usePA } from '@/pa/store'
import { dateKey, fmtClockTime, productivitySummary, tasksToday, upcomingReminders } from '@/pa/logic'
import { weekMinutes } from '@/lib/stats'
import { GAMES, gameById } from '@/games/registry'
import { PAGES } from '../nlp/intents'
import { resolveTheme } from '@/theme/engine'
import { useApp } from '@/store/app'
import { clearAllConversations, clearContextRows } from '../storage'
import { currentPath, go } from '../nav'
import { outbox } from '../outbox'
import { defineAction, fail, ok } from './types'
import { matchScore } from './util'

const pa = () => usePA.getState()
const ROUTES = new Set(PAGES.map((p) => p[0]))

// ---------- progress ----------
export const getDailyProgress = defineAction({
  name: 'getDailyProgress', group: 'progress', risk: 'low', description: 'Today at a glance: tasks, focus, practice and daily challenges.',
  schema: z.object({}),
  async run() {
    const d = await getDaily(dayKey()); const p = productivitySummary(pa().tasks, pa().focus, pa().notes, dateKey(new Date()))
    const goal = useApp.getState().settings.dailyGoalMinutes; const min = Math.round(d.practiceMs / 60000)
    const lines = [`Tasks done today: ${p.completedToday} (${p.dueToday} still due)`, `Focus: ${p.focusToday} min`, `Practice: ${min} of ${goal} min`, `Games today: ${d.games}, puzzles solved: ${d.puzzlesSolved}`]
    return ok(`Today: ${p.completedToday} task${p.completedToday === 1 ? '' : 's'} done, ${p.focusToday} minutes of focus, ${min}/${goal} minutes of practice.`, { data: { ...p, practiceMin: min }, card: { kind: 'progress', title: 'Today', lines, link: '/progress' } })
  },
})
export const getWeeklyProgress = defineAction({
  name: 'getWeeklyProgress', group: 'progress', risk: 'low', description: 'This week’s productivity and brain-training totals.',
  schema: z.object({}),
  async run() {
    const p = productivitySummary(pa().tasks, pa().focus, pa().notes, dateKey(new Date()))
    const week = weekMinutes(await listDaily()); const total = Math.round(week.reduce((a, d) => a + d.minutes, 0))
    const since = Date.now() - 7 * 86400000; const runs = (await listGameRuns()).filter((r) => r.at >= since)
    const chess = (await listGames()).filter((g) => g.status === 'finished' && g.updatedAt >= since).length
    const lines = [`Tasks completed: ${p.completedWeek}`, `Focus: ${p.focusWeek} min in ${p.sessionsWeek} session${p.sessionsWeek === 1 ? '' : 's'}`, `Practice: ${total} min`, `Games completed: ${runs.filter((r) => r.won).length + chess}`]
    return ok(`This week: ${p.completedWeek} tasks done, ${p.focusWeek} min focus, ${total} min practice, ${runs.filter((r) => r.won).length + chess} games completed.`, { data: { ...p, practiceMin: total }, card: { kind: 'progress', title: 'This week', lines, link: '/progress' } })
  },
})
export const getGameStatistics = defineAction({
  name: 'getGameStatistics', group: 'progress', risk: 'low', description: 'Per-game statistics (kept separate; never combined into one score).',
  schema: z.object({ game: z.string().optional() }),
  async run(p) {
    const stats = (await listStats()).filter((s) => !p.game || s.gameId === p.game)
    if (!stats.length) return ok(p.game ? `No ${gameById(p.game)?.name ?? p.game} statistics yet.` : 'No game statistics yet — play a game first!')
    const lines = stats.map((s) => `${gameById(s.gameId)?.name ?? s.gameId}: ${s.completed}/${s.played} completed${s.accuracyN ? ` · ${Math.round((s.accuracySum / s.accuracyN) * 100)}% accuracy` : ''}`)
    return ok(`Statistics for ${stats.length} game${stats.length === 1 ? '' : 's'}.`, { data: { lines }, card: { kind: 'progress', title: 'Game statistics', lines, link: '/progress' } })
  },
})
export const getTrainingHistory = defineAction({
  name: 'getTrainingHistory', group: 'progress', risk: 'low', description: 'Your most recent game sessions.',
  schema: z.object({ limit: z.number().int().min(1).max(20).default(5) }),
  async run(p) {
    const runs = (await listGameRuns()).sort((a, b) => b.at - a.at).slice(0, p.limit)
    if (!runs.length) return ok('No training sessions recorded yet.')
    const lines = runs.map((r) => `${gameById(r.gameId)?.name ?? r.gameId} · ${r.won ? 'completed' : 'not completed'} · ${new Date(r.at).toLocaleDateString()}`)
    return ok(`Your last ${runs.length} session${runs.length === 1 ? '' : 's'}.`, { data: { lines }, card: { kind: 'progress', title: 'Recent training', lines, link: '/progress' } })
  },
})

/** Text builders reused by chat and workflows. */
export async function buildDailySummary(): Promise<{ text: string; lines: string[] }> {
  const now = new Date(); const today = dateKey(now); const t = tasksToday(pa().tasks, today)
  const rem = upcomingReminders(pa().reminders, 3)
  const events = pa().events.filter((e) => e.date === today)
  const lines = [
    t.open.length + t.overdue.length ? `Tasks: ${[...t.overdue, ...t.open].slice(0, 5).map((x) => x.title).join(' · ')}` : 'Tasks: nothing due today',
    rem.length ? `Reminders: ${rem.map((r) => `${r.title} (${new Date(r.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true })})`).join(' · ')}` : 'Reminders: none upcoming',
    events.length ? `Schedule: ${events.map((e) => `${e.start ? fmtClockTime(e.start) + ' ' : ''}${e.title}`).join(' · ')}` : 'Schedule: no events today',
  ]
  return { text: `Here's your day:\n${lines.join('\n')}`, lines }
}
export async function buildWeeklyReport(): Promise<{ text: string; lines: string[] }> {
  const w = await getWeeklyProgress.run({}); const lines = ((w.card?.lines) ?? [])
  return { text: `${w.message}`, lines }
}
export const showDailySummary = defineAction({
  name: 'showDailySummary', group: 'progress', risk: 'low', description: 'Show today’s tasks, reminders and schedule in the assistant.',
  schema: z.object({}),
  async run() { const s = await buildDailySummary(); outbox.post({ text: s.text, cards: [{ kind: 'progress', title: 'Your day', lines: s.lines, link: '/' }] }); return ok('Showed today’s summary.', { data: { lines: s.lines }, card: { kind: 'progress', title: 'Your day', lines: s.lines, link: '/' } }) },
})
export const showWeeklyReport = defineAction({
  name: 'showWeeklyReport', group: 'progress', risk: 'low', description: 'Show the weekly productivity and brain-training report.',
  schema: z.object({}),
  async run() { const r = await buildWeeklyReport(); outbox.post({ text: `Your weekly report: ${r.text}`, cards: [{ kind: 'progress', title: 'This week', lines: r.lines, link: '/progress' }] }); return ok('Showed the weekly report.', { data: { lines: r.lines } }) },
})
export const summarizeCompletedTasks = defineAction({
  name: 'summarizeCompletedTasks', group: 'progress', risk: 'low', description: 'Summarise the tasks completed today.',
  schema: z.object({}),
  async run() {
    const today = dateKey(new Date()); const done = pa().tasks.filter((t) => t.done && t.doneAt && dateKey(new Date(t.doneAt)) === today)
    const text = done.length ? `This evening's recap — you completed ${done.length} task${done.length === 1 ? '' : 's'}: ${done.map((t) => t.title).join(', ')}.` : 'Evening recap: no tasks were completed today — tomorrow is a fresh start.'
    outbox.post({ text }); return ok(text, { data: { count: done.length } })
  },
})

// ---------- application ----------
export const navigateTo = defineAction({
  name: 'navigateTo', group: 'application', risk: 'low', description: 'Open a screen of the app using the real router.',
  schema: z.object({ path: z.string().refine((p) => ROUTES.has(p.split('?')[0]) || /^\/(g\/[a-z0-9-]+|analysis\/[\w-]+|play|versus|calendar)$/.test(p.split('?')[0]), 'That page does not exist.') }),
  async run(p) { const label = PAGES.find((x) => x[0] === p.path.split('?')[0])?.[1] ?? p.path; return (await go(p.path)) ? ok(`Opening ${label}.`, { data: { path: p.path }, card: { kind: 'navigation', title: label, link: p.path, tone: 'ok' } }) : fail(`I couldn't open ${label}.`) },
  verify: (p) => currentPath() === p.path.split('?')[0],
})
export const getCurrentPage = defineAction({
  name: 'getCurrentPage', group: 'application', risk: 'low', description: 'Which screen the user is on.',
  schema: z.object({}),
  async run() { const path = currentPath(); const label = PAGES.find((x) => x[0] === path)?.[1] ?? (path.startsWith('/g/') ? gameById(path.slice(3))?.name : undefined) ?? path; return ok(`You're on ${label}.`, { data: { path, label } }) },
})
export const changeTheme = defineAction({
  name: 'changeTheme', group: 'application', risk: 'low', description: 'Switch between light and dark mode.',
  schema: z.object({ theme: z.enum(['dark', 'light', 'toggle']) }),
  async run(p) {
    const cur = resolveTheme(useApp.getState().settings.theme); const next = p.theme === 'toggle' ? (cur === 'dark' ? 'light' : 'dark') : p.theme
    await useApp.getState().patchSettings({ theme: next })
    return ok(`Switched to ${next} mode.`, { data: { theme: next } })
  },
  verify: (_p, r) => useApp.getState().settings.theme === (r.data as { theme: string }).theme,
})

const SAFE_SETTINGS = {
  sound: z.boolean(), gameSound: z.boolean(), hints: z.boolean(), timed: z.boolean(), autoSave: z.boolean(), animations: z.boolean(), reducedMotion: z.boolean(), alarmSound: z.boolean(),
  showCoordinates: z.boolean(), showLegalMoves: z.boolean(), confirmResign: z.boolean(), agentSpeak: z.boolean(),
  defaultLevel: z.number().int().min(1).max(8), dailyGoalMinutes: z.number().int().min(5).max(240), focusMinutes: z.number().int().min(5).max(120), gameDifficulty: z.enum(['easy', 'medium', 'hard']), theme: z.enum(['dark', 'light', 'system']),
} as const
export const updateSettings = defineAction({
  name: 'updateSettings', group: 'application', risk: 'normal', description: 'Change a safe app setting (a fixed allow-list; no data, privacy or credential settings).',
  schema: z.object({ key: z.string(), value: z.union([z.boolean(), z.number(), z.string()]) }).superRefine((v, ctx) => { const s = (SAFE_SETTINGS as Record<string, z.ZodType>)[v.key]; if (!s) ctx.addIssue({ code: 'custom', message: `“${v.key}” is not a setting I'm allowed to change.` }); else if (!s.safeParse(v.value).success) ctx.addIssue({ code: 'custom', message: `That value is not valid for ${v.key}.` }) }),
  async run(p) { await useApp.getState().patchSettings({ [p.key]: p.value } as never); return ok(`Updated ${p.key} to ${String(p.value)}.`, { data: p }) },
  verify: (p) => (useApp.getState().settings as unknown as Record<string, unknown>)[p.key] === p.value,
})

export const searchApplication = defineAction({
  name: 'searchApplication', group: 'application', risk: 'low', description: 'Search notes, tasks, reminders, events, pages and games.',
  schema: z.object({ query: z.string().min(1) }),
  async run(p) {
    const hits: { kind: string; text: string; link: string }[] = []
    for (const n of pa().notes) if (matchScore(`${n.title} ${n.body}`, p.query) >= 2) hits.push({ kind: 'Note', text: n.title || n.body.slice(0, 40), link: `/notes?id=${n.id}` })
    for (const t of pa().tasks) if (matchScore(t.title, p.query) >= 2) hits.push({ kind: t.done ? 'Done task' : 'Task', text: t.title, link: '/tasks' })
    for (const r of pa().reminders) if (!r.done && matchScore(r.title, p.query) >= 2) hits.push({ kind: 'Reminder', text: r.title, link: '/' })
    for (const e of pa().events) if (matchScore(e.title, p.query) >= 2) hits.push({ kind: 'Event', text: e.title, link: '/calendar' })
    // Games and pages match on their name only (whole words), so "sleep time" never brings up a game through its description.
    const named = (name: string) => { const q = p.query.toLowerCase().split(/\W+/).filter((w) => w.length > 2); const n = name.toLowerCase().split(/\W+/); return q.length > 0 && q.every((w) => n.some((x) => x.startsWith(w))) }
    for (const g of GAMES) if (named(g.name)) hits.push({ kind: 'Game', text: g.name, link: g.route })
    for (const [path, label] of PAGES.map((x) => [x[0], x[1]])) if (named(label)) hits.push({ kind: 'Page', text: label, link: path })
    const top = hits.slice(0, 8)
    return ok(top.length ? `I found ${hits.length} match${hits.length === 1 ? '' : 'es'} in the app for “${p.query}”.` : `Nothing in the app matches “${p.query}”.`, { data: { hits: top }, card: top.length ? { kind: 'search', title: `In your app · “${p.query}”`, lines: top.map((h) => `${h.kind}: ${h.text}`), link: top[0].link } : undefined })
  },
})

export const clearAssistantHistory = defineAction({
  name: 'clearAssistantHistory', group: 'application', risk: 'high', description: 'Delete all assistant conversations and its remembered context (asks for confirmation).',
  schema: z.object({}),
  confirmText: () => 'Delete all assistant conversations and forget the context I remember? Your notes, tasks and games are not affected.',
  async run() { await clearAllConversations(); await clearContextRows(); window.dispatchEvent(new CustomEvent('agent-history-cleared')); return ok('Done — I cleared our conversations and my memory of them.') },
})
export const postAssistantMessage = defineAction({
  name: 'postAssistantMessage', group: 'application', risk: 'low', description: 'Show a message from the assistant in the chat (used by workflows).',
  schema: z.object({ text: z.string().min(1).max(2000) }),
  async run(p) { outbox.post({ text: p.text }); return ok(p.text) },
})

export const getApiUsageReport = defineAction({
  name: 'getApiUsageReport', group: 'application', risk: 'low', description: 'Report the API calls this device made to outside services, and what is left of today’s allowance.',
  schema: z.object({ days: z.number().int().min(1).max(31).default(7) }),
  async run(p) {
    const { since, rows } = usageOver(p.days)
    if (!since) return ok('API usage: no calls have been counted on this device in that time.', { data: { calls: 0 } })
    const lines = rows.map(({ service: s, total: t }) => {
      const today = usageOf(s)
      const left = s.limit ? ` Today: ${Math.max(0, s.limit - today.used).toLocaleString()} of ${s.limit.toLocaleString()} ${s.unit} left.` : today.left !== undefined && today.of ? ` Provider reports ${today.left.toLocaleString()} of ${today.of.toLocaleString()} left.` : ''
      return `${s.name}: ${t.calls} call${t.calls === 1 ? '' : 's'}${t.failed ? `, ${t.failed} failed` : ''}${t.tokens ? `, ${t.tokens.toLocaleString()} tokens` : ''}.${left}${today.limited ? ' Limit reached for now.' : ''}`
    })
    return ok(`API usage, last ${p.days} day${p.days === 1 ? '' : 's'} (counted on this device since ${since}):\n${lines.join('\n')}`.slice(0, 2000), { data: { calls: rows.reduce((n, r) => n + r.total.calls, 0) } })
  },
})

export const APP_ACTIONS = [getApiUsageReport, getDailyProgress, getWeeklyProgress, getGameStatistics, getTrainingHistory, showDailySummary, showWeeklyReport, summarizeCompletedTasks, navigateTo, getCurrentPage, changeTheme, updateSettings, searchApplication, clearAssistantHistory, postAssistantMessage]
