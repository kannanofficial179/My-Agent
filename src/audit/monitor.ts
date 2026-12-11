/**
 * Looks at the app's health while it is open and, only for what you have allowed, repairs it. Nothing is allowed until
 * you switch it on, high and critical repairs can never be switched on, and nothing runs while the app is closed.
 */
import { create } from 'zustand'
import { execute, latest, loadAudits, onHold, runAudit, scan, useAudit } from './engine'
import type { Found } from './types'

export interface Policy { /** Run every low-risk repair by itself. */ low: boolean; /** Medium-risk repairs allowed by name. */ ops: { id: string; title: string }[] }
const KEY = 'gm-heal-policy'
const read = (): Policy => { try { const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Policy>; return { low: !!p.low, ops: p.ops ?? [] } } catch { return { low: false, ops: [] } } }
export const useHealth = create<{ policy: Policy; at: number; open: number }>(() => ({ policy: read(), at: 0, open: 0 }))
export const reloadPolicy = () => useHealth.setState({ policy: read() })
export function setPolicy(p: Policy) { try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* storage unavailable */ } useHealth.setState({ policy: p }) }

export const allowed = (f: Found, p: Policy) => f.execution === 'auto' && !f.regression?.times && ((f.risk === 'low' && p.low) || (f.risk === 'medium' && p.ops.some((o) => o.id === f.id)))

let running: Promise<string[]> | null = null
/** One round: check, then repair what may be repaired unattended. Returns the ids it ran. */
export function healthRound(): Promise<string[]> {
  return (running ??= (async () => {
    await loadAudits()
    if (useAudit.getState().running || useAudit.getState().scanning) return []
    const { found } = await scan()
    useHealth.setState({ at: Date.now(), open: found.length })
    const policy = useHealth.getState().policy
    // a checklist you are in the middle of is left alone
    if (latest()?.tasks.some((t) => ['selected', 'ready', 'waiting_approval'].includes(t.status))) return []
    const ids: string[] = []
    // a problem that has returned before still gets its automatic repair, until the breaker says it keeps returning
    for (const f of found) if (f.fix && allowed({ ...f, regression: undefined }, policy) && !(await onHold(f.id))) ids.push(f.id)
    if (!ids.length) return []
    const audit = await runAudit()
    await execute(audit.id, ids, 'automatic')
    return ids
  })().finally(() => { running = null }))
}

const FIRST = 45_000; const EVERY = 30 * 60_000; const MIN_GAP = 5 * 60_000
export function startHealthMonitor(): () => void {
  const round = () => { if (!document.hidden && Date.now() - useHealth.getState().at >= MIN_GAP) void healthRound().catch(() => { /* the next round tries again */ }) }
  const first = setTimeout(round, FIRST); const every = setInterval(round, EVERY)
  window.addEventListener('online', round)
  return () => { clearTimeout(first); clearInterval(every); window.removeEventListener('online', round) }
}
