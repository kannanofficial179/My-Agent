/**
 * What Bobo may do in the browser, and the switches that take it away. Nothing here waits for a page, the network or an AI provider,
 * and nothing here closes a page the person has open.
 */
import { setActivity } from '@/agent/activity'
import { getSettingsRaw, saveSettingsRaw } from '@/db/db'
import { activePlan, stopNow } from '@/control/engine'
import { useControl } from '@/control/store'
import { useSafety } from './safetyState'
import { clearSites } from './site'

export { useSafety, type LastTask } from './safetyState'

const set = useSafety.setState, get = useSafety.getState, KEY = 'browserSafety'
const save = () => { const { bobo, analysisPaused } = get(); void saveSettingsRaw({ [KEY]: { bobo, analysisPaused } }).catch(() => undefined) }
export async function loadSafety() {
  if (get().loaded) return
  let s: { bobo?: string; analysisPaused?: boolean } = {}; try { s = ((await getSettingsRaw())[KEY] as typeof s) ?? {} } catch { /* first run */ }
  // a stop survives a refresh; if one was pressed while this was loading, that one counts
  if (!get().loaded) set({ loaded: true, ...(get().bobo === 'ready' && (s.bobo === 'stopped' || s.bobo === 'disabled') ? { bobo: s.bobo } : {}), analysisPaused: get().analysisPaused || s.analysisPaused === true })
}

const actions = new Set<AbortController>(), readings = new Set<AbortController>()
/** Registers work Bobo started, so a stop reaches it. `reading` work also ends when analysis is paused. */
export function work(kind: 'action' | 'reading', outer?: AbortSignal): { signal: AbortSignal; done(): void } {
  const ac = new AbortController(), pool = kind === 'action' ? actions : readings, on = () => ac.abort()
  if (outer?.aborted || get().bobo !== 'ready' || kind === 'reading' && get().analysisPaused) ac.abort(); else { pool.add(ac); outer?.addEventListener('abort', on, { once: true }) }
  return { signal: ac.signal, done() { pool.delete(ac); outer?.removeEventListener('abort', on) } }
}
const cut = (...pools: Set<AbortController>[]) => { for (const p of pools) { for (const a of p) a.abort(); p.clear() } }
export const isBrowserRun = () => !!activePlan()?.steps.some((s) => s.kind === 'browser.task')

export function mayAct(): string | null {
  return get().bobo === 'stopped' ? 'Bobo is stopped in the browser. Press Resume Bobo in the browser’s menu or in Settings → Browser to let it work again.' : get().bobo === 'disabled' ? 'Bobo’s browser control is switched off. You can turn it on in Settings → Browser. The browser itself still works.' : null
}
export const mayAnalyse = () => mayAct() ?? (get().analysisPaused ? 'Page analysis is paused. Resume it in the browser’s menu or in Settings → Browser.' : null)

/** Stops Bobo everywhere at once: the running task, what is queued, requests, analysis and learning. Pages stay as they are. */
export function emergencyStop() {
  set({ bobo: 'stopped', stops: get().stops + 1, last: null, todo: [] })         // first: anything that checks from now on is refused
  cut(actions, readings); stopNow('Bobo stopped for safety'); setActivity('Bobo stopped for safety')
  useControl.getState().say('Emergency stop'); save()
}
export function resumeBobo() { set({ bobo: 'ready' }); useControl.getState().say('Bobo may use the browser again'); save() }
/** Takes away Bobo's use of the browser and what it held for its tasks. */
export function disableBobo() {
  set({ bobo: 'disabled', stops: get().stops + 1, last: null, todo: [], readable: [] }); cut(actions, readings); clearSites()
  if (isBrowserRun()) stopNow('Bobo’s browser control was switched off')
  useControl.getState().say('Bobo’s browser control switched off'); save()
}
export function pauseAnalysis(p: boolean) { set({ analysisPaused: p }); if (p) cut(readings); save() }
