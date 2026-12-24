/** How far Bobo is, from what has really been done: measured where the work can be counted, otherwise the small actions finished out of those the job has. */
import type { Plan, PlanStep } from './types'

/** The small actions each job in the app is made of. */
const PARTS: Record<string, number> = { navigate: 1, 'notes.create': 6, 'notes.delete': 4, 'tasks.create': 5, 'tasks.complete': 2, 'reminders.create': 5, 'focus.start': 4, 'budgets.create': 5 }
type Micro = NonNullable<PlanStep['micro']>[number]
const pct = (n: number, top = 99) => Math.max(0, Math.min(top, Math.floor(n * 100 + 1e-6)))
export const itemPct = (m: Micro) => (m.state === 'done' ? 100 : pct(m.progress ?? 0))
export function stepPct(s: PlanStep): number {
  if (s.status === 'done') return 100
  const known = s.progress ?? (s.micro ?? []).filter((m) => m.state === 'done').length / (PARTS[s.kind] ?? Math.max(2, (s.micro?.length ?? 0) + 1))
  return s.status === 'verifying' ? Math.max(95, pct(known)) : pct(known, s.progress === undefined ? 90 : 99)
}
/** Null for a chess game: nobody knows how long it will be. */
export function planPct(p: Plan): number | null {
  if (!p.steps.length || p.steps.some((s) => s.kind === 'chess.play')) return null
  return p.outcome === 'completed' ? 100 : Math.floor(p.steps.reduce((a, s) => a + stepPct(s), 0) / p.steps.length)
}
