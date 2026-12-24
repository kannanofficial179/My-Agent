/** Bobo ⇄ the browser. Decides whether a message is about a browser, which browser can do it, and says honestly what happened. */
import { llmEnabled } from '@/agent/llm'
import { assistantMayUse } from '@/studio/store'
import { isRunning, newPlan, runPlan } from '../engine'
import { disconnect, emergencyStop, enabled, loadAccess, setLast, useAccess } from './access'
import { parseBrowser, type Step } from './intent'
import { useReader } from './reader'
import { lastReport } from './skill'

export interface BrowserReply { text: string; ok: boolean; chips?: string[] }
const FRESH = 30 * 60_000
let usedAt = 0
export const resetBrowserMemory = () => { usedAt = 0; extra = '' }
/** An answer the person gave mid-task. Kept in memory only: it may be personal. */
let extra = ''

const WHY: Record<string, string> = {
  EMERGENCY_STOPPED: 'Browser control stopped for safety. It stays off until you turn it on again in Settings → Chromium Control.',
  DISCONNECTED: 'Chrome is not connected right now. Open Settings → Chromium Control and press Connect.',
  ERROR: 'Chrome control has a problem. Settings → Chromium Control shows what to fix.',
}
const notConnected = () => WHY[useAccess.getState().status] ?? 'Using your real Chrome needs the Hobbay Companion app on this Android phone, connected in Settings → Chromium Control. A web app cannot control Chrome by itself.'
/** What the in-app reader can do without the companion. */
const readerCan = (steps: Step[]) => steps.every((s) => s.do === 'open' || s.do === 'search' && !s.on || s.do === 'read' || s.do === 'summarize' || s.do === 'nav' || s.do === 'click')

export async function runBrowser(goal: string, o: { steps?: Step[]; via: 'chrome' | 'reader'; done?: string[]; extra?: string }): Promise<BrowserReply> {
  if (isRunning()) return { text: 'I am in the middle of something. Say “stop” to cancel it, or wait for it to finish.', ok: false, chips: ['Stop'] }
  const r = await runPlan(newPlan(goal.slice(0, 140), [{ kind: 'browser.task', params: { goal, ...o } }])); usedAt = Date.now()
  const rep = lastReport()
  if (r.plan.outcome === 'stopped') return { text: useAccess.getState().status === 'EMERGENCY_STOPPED' ? `Browser control stopped for safety. ${WHY.EMERGENCY_STOPPED.split('. ')[1]}` : 'Stopped. Nothing more was done in the browser.', ok: true }
  if (!rep) return { text: r.plan.error ?? r.summary, ok: false, chips: useAccess.getState().last ? ['Continue', 'Cancel browser task'] : undefined }
  if (rep.question) return { text: rep.text.includes(rep.question) ? rep.text : `${rep.text}\n${rep.question}`, ok: true, chips: ['Cancel browser task'] }
  return { text: rep.status === 'complete' ? rep.text : `Not finished: ${rep.text}`, ok: rep.status === 'complete', chips: rep.status === 'complete' ? undefined : o.steps ? undefined : ['Continue', 'Cancel browser task'] }
}

export async function browserFlow(text: string, marked = false): Promise<BrowserReply | null> {
  await loadAccess()
  const st = useAccess.getState(), on = enabled(), last = st.last && Date.now() - st.last.at < FRESH * 2 ? st.last : null
  const reading = Date.now() - useReader.getState().usedAt < FRESH && useReader.getState().stack.length > 0
  const p = parseBrowser(text, { browsing: on ? Date.now() - usedAt < FRESH : reading, paused: !!last })
  if (p?.kind === 'emergency') { if (!on && !isRunning() && st.status !== 'ENABLING') return null; await emergencyStop('Emergency stop, asked for in chat'); return { text: WHY.EMERGENCY_STOPPED, ok: true } }
  if (p?.kind === 'disconnect') { if (!on) return { text: 'Chrome is not connected, so nothing is being controlled.', ok: true }; await disconnect(); return { text: 'Browser control stopped and Chrome disconnected. Your tabs were left as they are.', ok: true } }
  if (p?.kind === 'drop') { extra = ''; setLast(null); return { text: 'Okay, I dropped that browser task.', ok: true } }
  const may = () => { const g = assistantMayUse('research'); return g.ok ? null : { text: `${g.who} isn’t allowed to use ${g.need}. Switch to Bobo first.`, ok: false } }

  // the answer to a question Bobo asked in the middle of a task, or “continue” after an interruption
  if (last && (p?.kind === 'continue' || last.question && !p)) {
    if (!on) return { text: `${notConnected()} Your task is kept: say “continue” once it is connected.`, ok: false }
    if (last.question && p?.kind !== 'continue') extra = `${extra ? `${extra}; ` : ''}${last.question} → ${text.trim().slice(0, 400)}`
    const no = may(); if (no) return no
    return runBrowser(last.goal, { via: 'chrome', done: last.done, extra })
  }
  if (!p || (p.kind !== 'steps' && p.kind !== 'task')) return null
  extra = ''
  if (on) {
    if (p.kind === 'task' && !p.explicit && !llmEnabled()) return null                 // let Bobo's other skills try before saying it needs a provider
    return may() ?? runBrowser(text.trim(), { steps: p.kind === 'steps' ? p.steps : undefined, via: 'chrome' })
  }
  if (p.chrome) return { text: `${notConnected()}${p.kind === 'steps' && readerCan(p.steps) ? ' I can open public pages in the in-app browser instead, as text: leave out “in Chrome”.' : ''}`, ok: false, chips: ['Open Chromium Control settings'] }
  if (p.kind === 'steps' && !marked && (p.explicit || reading && p.steps[0].do !== 'open' && p.steps[0].do !== 'search')) {
    if (!readerCan(p.steps)) return reading || p.explicit ? { text: `The in-app browser can open, search and read public pages, but not press buttons or fill forms. ${notConnected()}`, ok: false } : null
    return may() ?? runBrowser(text.trim(), { steps: p.steps, via: 'reader' })
  }
  return null
}
