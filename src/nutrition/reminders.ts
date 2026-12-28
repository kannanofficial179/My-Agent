/** Reminders the person switched on. A web app can only show them while it is open (or still running in the background), and the settings say so. */
import { useApp } from '@/store/app'
import { dateIn, dayTotals } from './calc'
import { nutritionPrefs, type NutritionPrefs } from './prefs'
import { loadNutrition, profileOr, useNutrition } from './store'
import { targets } from './targets'

const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3)
export const quietNow = (p: Pick<NutritionPrefs, 'quietFrom' | 'quietTo'>, m: number) => { const a = mins(p.quietFrom), b = mins(p.quietTo); return a === b ? false : a < b ? m >= a && m < b : m >= a || m < b }
export interface Due { id: string; title: string; body: string; to: string }
export interface Facts { water: number; goal: number; lastWater: number; lastFood: number }
/** What should be said at this minute. `said` holds what was already shown, so nothing repeats. Words stay general: a lock screen may show them. */
export function due(p: NutritionPrefs, now: Date, said: Set<string>, f: Facts): Due[] {
  const m = now.getHours() * 60 + now.getMinutes(), day = dateIn(+now), out: Due[] = []; if (!p.enabled || quietNow(p, m)) return out
  // A reminder that came due while the app was closed is shown up to 20 minutes late, and after that not at all.
  const at = (t: string) => m >= mins(t) && m < mins(t) + 20, add = (d: Due) => { if (!said.has(d.id)) out.push(d) }
  if (p.water.on && m >= mins(p.water.from) && m <= mins(p.water.to) && f.water < f.goal) { const n = Math.floor((m - mins(p.water.from)) / p.water.every), since = +now - f.lastWater; if (since > p.water.every * 45_000 && (m - mins(p.water.from)) % p.water.every < 20) add({ id: `${day}:water:${n}`, title: 'Time for some water', body: 'A glass now, if you feel like it.', to: '/nutrition' }) }
  if (p.meals.on) for (const t of p.meals.times) if (at(t) && +now - f.lastFood > 90 * 60_000) add({ id: `${day}:meal:${t}`, title: 'Log your meal', body: 'Add what you had while it’s fresh in your mind.', to: '/nutrition' })
  if (p.plan.on && at(p.plan.at)) add({ id: `${day}:plan`, title: 'Plan tomorrow’s meals', body: 'It takes a minute.', to: '/nutrition?tab=plan' })
  if (p.week.on && now.getDay() === p.week.day && at(p.week.at)) add({ id: `${day}:week`, title: 'Your week is ready to look at', body: 'See what you logged.', to: '/nutrition?tab=reports' })
  return out
}
const KEY = 'hobbay-nutrition-said', read = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]) } catch { return new Set<string>() } }
export async function tick(now = new Date()): Promise<number> {
  const p = nutritionPrefs(); if (!p.enabled || !(p.water.on || p.meals.on || p.plan.on || p.week.on)) return 0
  await loadNutrition(); const { logs } = useNutrition.getState(), today = dateIn(+now), of = (w: boolean) => Math.max(0, ...logs.filter((e) => (e.type === 'WATER') === w).slice(-5).map((e) => e.at)), said = read()
  const list = due(p, now, said, { water: dayTotals(logs, today).water, goal: targets(profileOr()).water.goal, lastWater: of(true), lastFood: of(false) })
  for (const d of list) { useApp.getState().notify({ title: d.title, body: d.body, kind: 'info', to: d.to }); said.add(d.id) }
  if (list.length) localStorage.setItem(KEY, JSON.stringify([...said].slice(-60)))
  return list.length
}
export function startReminders() { const run = () => void tick().catch(() => {}), t = setInterval(run, 60_000), v = () => { if (!document.hidden) run() }; document.addEventListener('visibilitychange', v); run(); return () => { clearInterval(t); document.removeEventListener('visibilitychange', v) } }
