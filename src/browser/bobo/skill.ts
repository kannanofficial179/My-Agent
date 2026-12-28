/** Registers browsing as one more Bobo Control action, so runs share its executor: stop, pause, confirmation, checklist, light and history. */
import { styleHints } from '@/adaptive/adapt'
import { setActivity } from '@/agent/activity'
import { chat, llmEnabled } from '@/agent/llm'
import { listMemories } from '@/agent/memory'
import { Stopped, sleep } from '@/control/driver'
import { confirmFromUser, isPaused } from '@/control/engine'
import { registerAction } from '@/control/skills'
import { useApp } from '@/store/app'
import { mayAct, mayAnalyse, useSafety, work } from '../safety'
import { useBrowser } from '../store'
import { BrowserError } from '../types'
import { runSteps, runTask, type AgentDeps, type Report } from './agent'
import { runLive } from '../live/agent'
import { connect } from '../live/client'
import { begin, isOver, note, useTasks } from '../live/tasks'
import { provider } from '../provider'
import type { TaskRow } from '../types'
import type { Step } from './intent'
import type { FilmAsk } from '@/films/ask'

let report: Report | null = null
/** The last run's outcome, for the chat reply. */
export const lastReport = () => report
const BORDER = { working: 'active', reading: 'active', verifying: 'verifying', moving: 'navigating' } as const

registerAction({
  kind: 'browser.task', module: null,
  /** Its own permission, separate from Bobo Control's switch: the browser's safety state. */
  gate: () => mayAct(),
  label: (p) => String(p.goal),
  validate: (p) => (String(p.goal ?? '').trim() ? null : 'What should Bobo do in the browser?'),
  async run(ctx, p) {
    report = null; let trusted = false; const goal = String(p.goal), steps = p.steps as Step[] | undefined, extra = p.extra ? String(p.extra) : '', done = (p.done as string[] | undefined) ?? [], job = work('action', ctx.signal), ai = llmEnabled()
    await connect(); const live = !!provider().live, resume = p.resume as TaskRow | undefined, film = (p.film as FilmAsk | undefined) ?? resume?.film
    const deps: AgentDeps = {
      signal: job.signal,
      unpaused: async () => { while (isPaused()) await sleep(120, ctx.signal) },
      report(label, state) { if (live && !steps) note({ now: label }); ctx.micro?.(label); ctx.activity(label); ctx.border(BORDER[state]); setActivity(`${label}…`) },
      progress: (job, item) => ctx.progress?.(job, item),
      todo: (todo) => useSafety.setState({ todo }),
      ask: (t) => { setActivity('Waiting for your answer…', { type: 'confirm', stage: 'WAITING_FOR_USER', done: 'Got your answer' }); return confirmFromUser(t, ctx.signal) },
      async mayRead(host) {
        const no = mayAnalyse(); if (no) throw new BrowserError('paused', no)
        const { analysis } = useBrowser.getState().prefs
        if (analysis === 'off') throw new BrowserError('declined', 'Page analysis is off, so I didn’t read the page. You can allow it in Settings → Browser.')
        if (analysis === 'ask' && host && !useSafety.getState().readable.includes(host) && !(live && !steps && trusted)) {
          if (!await confirmFromUser(live ? `Let Bobo read and use ${steps ? host : 'the websites this task needs'}? It sees what the live browser shows, also where you are signed in${ai ? ', and the page text is sent to your AI provider' : ''}. It still asks before buying, booking, sending or deleting. This lasts until you close Hobbay.` : `Let Bobo read ${host}? Hobbay’s server fetches the public page${ai ? ', and its text is sent to your AI provider' : ''}. This lasts until you close Hobbay.`, ctx.signal)) throw new BrowserError(ctx.signal.aborted ? 'stopped' : 'declined', `I didn’t read ${host}.`)
          trusted = true; useSafety.setState({ readable: [...useSafety.getState().readable, host] })
        }
        return work('reading', job.signal)
      },
      think: ai ? async (system, user, signal) => { const share = useApp.getState().settings.agentShareData, r = await chat([system, share ? styleHints() : ''].filter(Boolean).join('\n'), user, fetch.bind(globalThis), { signal, maxInput: live ? 24_000 : 16_000, maxTokens: 1000, timeoutMs: 60_000 }); if ('error' in r) throw new BrowserError(r.kind === 'CANCELLED' ? 'stopped' : 'ai', r.error); return r.text } : null,
      about: !steps && useApp.getState().settings.agentShareData ? (await listMemories()).slice(0, 30).map((m) => `${m.key}: ${m.value}`).join('; ') : '',
    }
    try {
      report = film ? await (await import('@/films/agent')).runFilm(film, deps, resume) : steps ? await runSteps(steps, deps) : live ? await runLive(goal, deps, resume, extra) : await runTask(extra ? `${goal}\n(The person added: ${extra})` : goal, deps, done)
      useSafety.setState({ last: report.status === 'complete' || steps || film ? null : { goal, done: report.done.slice(-20), question: report.question, at: Date.now() } })
      if (live && steps && report.done.length) { if (!useTasks.getState().task) begin(goal); note({ updated: Date.now() }); if (!isOver(useTasks.getState().task!) && useTasks.getState().task!.state === 'CREATED') note({ state: 'COMPLETED', steps: report.done.map((label) => ({ label, ok: true, at: Date.now() })), answer: report.text.slice(0, 1200) }) }
    } catch (e) {
      const t = (live || film) && !steps ? useTasks.getState().task : null; if (t && !isOver(t)) note({ state: ctx.signal.aborted ? 'CANCELLED' : 'PAUSED', now: undefined, error: ctx.signal.aborted ? 'You stopped it.' : e instanceof Error ? e.message : undefined })
      // analysis paused half-way is an outcome to explain; any other cancelled work is a stop
      if (e instanceof BrowserError && e.code === 'stopped' && !ctx.signal.aborted && useSafety.getState().analysisPaused) throw new Error('Page analysis was paused, so I stopped reading.')
      if (ctx.signal.aborted || e instanceof BrowserError && e.code === 'stopped') throw new Stopped()
      throw e instanceof BrowserError ? new Error(e.message) : e
    } finally { job.done(); useSafety.setState({ todo: [] }) }
  },
  async verify() {
    if (!report) throw new Error('The browser gave no result.')
    if (report.status !== 'complete') throw new Error(report.text || 'The task was not finished.')
    return report.done.length ? `Done: ${report.done.at(-1)}` : 'Answered from the browser'
  },
})
