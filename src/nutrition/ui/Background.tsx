import { useEffect } from 'react'
import { useNutritionPrefs } from '../prefs'
/** Reminders and the optional account copy, loaded only while the module is on. */
export function NutritionBackground() {
  const p = useNutritionPrefs(), remind = p.enabled && (p.water.on || p.meals.on || p.plan.on || p.week.on), on = p.enabled
  useEffect(() => { if (!remind) return; let stop: (() => void) | undefined, gone = false; void import('../reminders').then((m) => { if (!gone) stop = m.startReminders() }); return () => { gone = true; stop?.() } }, [remind])
  useEffect(() => { if (!on) return; let stop: (() => void) | undefined, gone = false; const t = setTimeout(() => void import('../sync').then((m) => { if (!gone) stop = m.startNutritionSync() }), 3000); return () => { gone = true; clearTimeout(t); stop?.() } }, [on])
  return null
}
