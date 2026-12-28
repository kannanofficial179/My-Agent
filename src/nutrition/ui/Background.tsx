import { useEffect } from 'react'
import { useNutritionPrefs } from '../prefs'
/** Loads a part and starts it. Without a connection it may not load: then it starts once the connection is back. */
function startLater<T>(load: () => Promise<T>, start: (m: T) => (() => void) | undefined, wait = 0) {
  let stop: (() => void) | undefined, gone = false, busy = false
  const go = () => { if (busy || gone) return; busy = true; load().then((m) => { if (!gone) stop = start(m) ?? undefined }, () => { busy = false; if (!gone) window.addEventListener('online', go, { once: true }) }) }
  const t = setTimeout(go, wait)
  return () => { gone = true; clearTimeout(t); window.removeEventListener('online', go); stop?.() }
}
/** Reminders and the optional account copy, loaded only while the module is on. */
export function NutritionBackground() {
  const p = useNutritionPrefs(), remind = p.enabled && (p.water.on || p.meals.on || p.plan.on || p.week.on), on = p.enabled
  useEffect(() => (remind ? startLater(() => import('../reminders'), (m) => m.startReminders()) : undefined), [remind])
  useEffect(() => (on ? startLater(() => import('../sync'), (m) => m.startNutritionSync(), 3000) : undefined), [on])
  return null
}
