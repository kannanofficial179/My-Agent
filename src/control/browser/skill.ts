/** Registers the browser agent as one more Chromium Control action, so runs share its executor: stop, pause, confirmation, checklist and history. */
import { chat, llmEnabled } from '@/agent/llm'
import { listMemories } from '@/agent/memory'
import { setActivity } from '@/agent/activity'
import { useApp } from '@/store/app'
import { isPaused } from '../engine'
import { Stopped, sleep } from '../driver'
import { registerAction } from '../skills'
import { useControl } from '../store'
import { activeBridge, enabled, setLast, useAccess } from './access'
import { runSteps, runTask, type AgentDeps, type Report } from './agent'
import { chromeBackend } from './chrome'
import type { Step } from './intent'
import { styleHints } from '@/adaptive/adapt'
import { readerBackend } from './reader'
import { BrowserError, type Backend } from './types'

/** The last run's outcome, for the chat reply. */
let report: Report | null = null
export const lastReport = () => report
let replace: Backend | null = null
/** Tests supply a scripted browser. */
export const setTestBackend = (b: Backend | null) => { replace = b }

const BORDER = { working: 'active', reading: 'active', verifying: 'verifying', moving: 'navigating', typing: 'typing' } as const

registerAction({
  kind: 'browser.task', module: null,
  /** Its own permission, not the in-app one: real Chrome needs a live, consented companion session. The reader needs neither. */
  gate: (p) => (p.via === 'chrome' && !replace && !enabled() ? 'Chrome is not connected. Turn on Chromium Access in Settings → Chromium Control.' : null),
  label: (p) => String(p.goal),
  validate: (p) => (String(p.goal ?? '').trim() ? null : 'What should Bobo do in the browser?'),
  async run(ctx, p) {
    const chrome = p.via === 'chrome', backend = replace ?? (chrome ? chromeBackend : readerBackend), goal = String(p.goal), steps = p.steps as Step[] | undefined, extra = p.extra ? String(p.extra) : ''
    report = null
    let where = '', told = isPaused()
    // pausing in Hobbay has to hold the phone as well
    const off = chrome && !replace ? useControl.subscribe(() => { const now = isPaused(); if (now !== told) { told = now; try { activeBridge().pause(now) } catch { /* gone */ } useAccess.setState({ status: now ? 'PAUSED' : 'ENABLED' }) } }) : () => undefined
    const share = useApp.getState().settings.agentShareData
    const deps: AgentDeps = {
      backend, signal: ctx.signal,
      unpaused: async () => { while (isPaused()) await sleep(120, ctx.signal) },
      report(label, state) { ctx.micro?.(label); ctx.activity(where ? `${label} · ${where}` : label); ctx.border(BORDER[state]); setActivity(`${label}…`) },
      page(host, todo) { where = host; useAccess.setState({ site: host, ...(todo.length ? { todo } : {}) }) },
      think: llmEnabled() ? async (system, user) => { const r = await chat([system, share ? styleHints() : ''].filter(Boolean).join('\n'), user, fetch.bind(globalThis), { signal: ctx.signal, maxInput: 16_000, maxTokens: 1200, timeoutMs: 60_000 }); if ('error' in r) throw new BrowserError(r.kind === 'CANCELLED' ? 'stopped' : 'ai', r.error); return r.text } : null,
      about: share && !steps ? (await listMemories()).slice(0, 30).map((m) => `${m.key}: ${m.value}`).join('; ') : '',
    }
    try {
      if (chrome) { ctx.activity('Bringing Chrome to the front'); ctx.border('navigating') }
      await backend.begin(goal, ctx.signal)
      const done = (p.done as string[] | undefined) ?? []
      report = steps ? await runSteps(steps, deps) : await runTask(extra ? `${goal}\n(The person added: ${extra})` : goal, deps, done)
      setLast(report.status === 'complete' ? null : { goal, done: report.done.slice(-20), host: report.host, at: Date.now(), question: report.question })
      await backend.end(report.status === 'complete' ? 'Done. The answer is in Hobbay.' : 'Stopped. See Hobbay for details.')
    } catch (e) {
      if (e instanceof BrowserError && e.code === 'stopped' || ctx.signal.aborted) throw new Stopped()
      const x = e instanceof BrowserError ? e : new BrowserError('failed', 'The browser step failed unexpectedly.')
      const done = useControl.getState().plan?.steps.flatMap((s) => s.micro ?? []).filter((m) => m.state === 'done' && !/^(?:Check|Decide|Look)/.test(m.label)).map((m) => m.label) ?? []
      // keep what is needed to carry on; a refused or lost step is never repeated by itself
      setLast({ goal, done: done.slice(-20), host: useAccess.getState().site, at: Date.now() })
      await backend.end('Bobo stopped. See Hobbay for details.')
      throw new Error(x.code === 'chrome_not_front' ? `${x.message} Bring it back and say “continue”.` : x.message)
    } finally { off(); useAccess.setState({ site: '', todo: [], approval: null }) }
  },
  async verify() {
    if (!report) throw new Error('The browser gave no result.')
    // each step was checked against the browser as it happened; an unfinished task is not reported as a success
    if (report.status !== 'complete') throw new Error(report.text || 'The task was not finished.')
    return report.done.length ? `Checked in the browser: ${report.done.at(-1)}` : 'Read from the browser'
  },
})
