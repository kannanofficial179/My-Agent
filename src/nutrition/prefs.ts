/** Switches for the module itself. They live in the app's settings record; nothing about health is kept here. */
import { useApp } from '@/store/app'

export interface NutritionPrefs { enabled: boolean; home: boolean; animate: boolean
  water: { on: boolean; every: number; from: string; to: string }; meals: { on: boolean; times: string[] }; plan: { on: boolean; at: string }; week: { on: boolean; day: number; at: string }; quietFrom: string; quietTo: string }
export const NUTRITION: NutritionPrefs = { enabled: true, home: true, animate: true, water: { on: false, every: 120, from: '08:00', to: '20:00' }, meals: { on: false, times: ['09:00', '13:30', '20:30'] }, plan: { on: false, at: '19:00' }, week: { on: false, day: 0, at: '18:00' }, quietFrom: '22:00', quietTo: '07:00' }
const time = (v: unknown, d: string) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d), bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d), num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && v >= lo && v <= hi ? Math.round(v) : d)
export function cleanNutrition(raw: unknown): NutritionPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<NutritionPrefs>, D = NUTRITION
  return { enabled: bool(r.enabled, D.enabled), home: bool(r.home, D.home), animate: bool(r.animate, D.animate), water: { on: bool(r.water?.on, false), every: num(r.water?.every, 30, 360, D.water.every), from: time(r.water?.from, D.water.from), to: time(r.water?.to, D.water.to) },
    meals: { on: bool(r.meals?.on, false), times: Array.isArray(r.meals?.times) ? r.meals.times.map((t) => time(t, '')).filter(Boolean).slice(0, 6) : D.meals.times }, plan: { on: bool(r.plan?.on, false), at: time(r.plan?.at, D.plan.at) }, week: { on: bool(r.week?.on, false), day: num(r.week?.day, 0, 6, 0), at: time(r.week?.at, D.week.at) }, quietFrom: time(r.quietFrom, D.quietFrom), quietTo: time(r.quietTo, D.quietTo) }
}
export const nutritionPrefs = () => cleanNutrition(useApp.getState().settings.nutrition)
export const useNutritionPrefs = () => cleanNutrition(useApp((s) => s.settings.nutrition))
export const saveNutritionPrefs = (patch: Partial<NutritionPrefs>) => useApp.getState().patchSettings({ nutrition: { ...nutritionPrefs(), ...patch } })
