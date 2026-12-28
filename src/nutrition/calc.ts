/** The one place where nutrition is added up. Every screen, report and Bobo answer reads its totals from here. */
import { gramsFor, hasStyle, styled, type Catalogue } from './foods'
import { NUTRIENTS, type Food, type Item, type LogEntry, type Nutrient, type Nutrients, type Style } from './types'

const r2 = (n: number) => Math.round(n * 100) / 100
export const scale = (per100: Nutrients, grams: number): Nutrients => Object.fromEntries(NUTRIENTS.map((k) => [k, per100[k] === null ? null : r2(per100[k]! * grams / 100)])) as Nutrients

export interface MakeItem { qty?: number; unit?: string; grams?: number; style?: Style; confidence?: number; corrected?: boolean; mine?: Map<string, number>; /** The amount was judged from a photo. */ guessed?: boolean }
/** A food and an amount become a record with its own copy of the numbers, so a later change to the tables never rewrites the past. */
export function makeItem(cat: Catalogue | null, food: Food, o: MakeItem): Item | null {
  const unit = o.unit ?? (o.grams !== undefined ? 'g' : food.portions[0]?.unit ?? 'g'), qty = o.qty ?? (unit === 'g' ? o.grams ?? food.usual : 1)
  const grams = o.grams ?? gramsFor(food, qty, unit, o.mine); if (grams === null || !(grams > 0) || grams > 20_000) return null
  const dish = !!cat && hasStyle(cat, food.id), style = dish ? o.style ?? 'usual' : undefined
  const per100 = (dish && cat && style ? styled(cat, food.id, style) : null) ?? food.per100, n = scale(per100, grams)
  const item: Item = { foodId: food.id, name: food.name, ...(food.ta ? { ta: food.ta } : {}), grams: r2(grams), qty: r2(qty), unit, n, source: food.source, ...(style ? { style } : {}), ...(o.confidence !== undefined ? { confidence: o.confidence } : {}), ...(o.corrected ? { corrected: true } : {}) }
  if (n.kcal !== null) {
    // How it was cooked, and how big "one" was, are the two things nobody measured.
    let low = n.kcal, high = n.kcal
    if (dish && cat && !o.style) { low = (styled(cat, food.id, 'light')!.kcal ?? 0) * grams / 100; high = (styled(cat, food.id, 'rich')!.kcal ?? 0) * grams / 100 }
    const loose = o.guessed ? 0.25 : unit === 'g' || unit === 'ml' || o.mine?.has(`${food.id}|${unit}`) || food.source === 'label' || food.source === 'barcode' ? 0.03 : 0.12
    low = Math.min(low, n.kcal) * (1 - loose); high = Math.max(high, n.kcal) * (1 + loose)
    item.low = Math.round(low); item.high = Math.round(high)
  }
  return item
}

export interface Totals extends Nutrients { /** Foods in the sum whose source does not give this value. */ missing: Partial<Record<Nutrient, number>>; items: number; low: number; high: number }
export function total(items: Item[]): Totals {
  const sum = Object.fromEntries(NUTRIENTS.map((k) => [k, 0])) as Record<Nutrient, number>, seen = {} as Record<Nutrient, number>, missing: Totals['missing'] = {}; let low = 0, high = 0
  for (const i of items) {
    for (const k of NUTRIENTS) { const v = i.n[k]; if (v === null || v === undefined) missing[k] = (missing[k] ?? 0) + 1; else { sum[k] += v; seen[k] = (seen[k] ?? 0) + 1 } }
    low += i.low ?? i.n.kcal ?? 0; high += i.high ?? i.n.kcal ?? 0
  }
  const out = Object.fromEntries(NUTRIENTS.map((k) => [k, items.length && !seen[k] ? null : r2(sum[k])])) as Nutrients
  return { ...out, missing, items: items.length, low: Math.round(low), high: Math.round(high) }
}
export interface DayTotals extends Totals { /** Plain water, ml. */ water: number; /** Other drinks, ml. */ drinks: number; meals: number; entries: number }
const DRINKS = (e: LogEntry) => e.type === 'DRINK' ? e.items.reduce((s, i) => s + i.grams, 0) : 0
export function dayTotals(entries: LogEntry[], date?: string): DayTotals {
  const day = entries.filter((e) => !e.gone && (!date || e.date === date)), food = day.filter((e) => e.type !== 'WATER')
  return { ...total(food.flatMap((e) => e.items)), water: Math.round(day.reduce((s, e) => s + (e.type === 'WATER' ? e.ml ?? 0 : 0), 0)), drinks: Math.round(day.reduce((s, e) => s + DRINKS(e), 0)), meals: food.filter((e) => e.type !== 'DRINK').length, entries: day.length }
}
export const isDrink = (f: Food) => f.liquid

// ------------------------------------------------------------ days, always in the time zone where the person is
export const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' } }
/** The calendar day of a moment, in a given time zone. */
export function dateIn(at: number, tz = zone()): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at) } catch { return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(at) }
}
export function shiftDay(date: string, by: number): string { const [y, m, d] = date.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d + by)); return t.toISOString().slice(0, 10) }
/** The last `n` days, oldest first, ending on `end`. */
export const daysBack = (n: number, end = dateIn(Date.now())) => Array.from({ length: n }, (_, i) => shiftDay(end, i - n + 1))
export const mondayOf = (date: string) => { const w = new Date(`${date}T00:00:00Z`).getUTCDay(); return shiftDay(date, -((w + 6) % 7)) }

export interface PeriodReport {
  days: { date: string; t: DayTotals | null }[]; logged: number; missing: string[]
  /** Averages over the days that have food logged, never over empty ones. */ avg: Nutrients & { water: number | null }; waterDays: number
}
export function period(entries: LogEntry[], dates: string[]): PeriodReport {
  const by = new Map<string, LogEntry[]>(); for (const e of entries) if (!e.gone) by.set(e.date, [...(by.get(e.date) ?? []), e])
  const days = dates.map((date) => ({ date, t: by.has(date) ? dayTotals(by.get(date)!) : null })), eaten = days.filter((d) => d.t && d.t.items > 0), wet = days.filter((d) => d.t && d.t.water > 0)
  const mean = (k: Nutrient) => { const v = eaten.map((d) => d.t![k]).filter((x): x is number => x !== null); return v.length ? r2(v.reduce((a, b) => a + b, 0) / v.length) : null }
  return { days, logged: eaten.length, missing: days.filter((d) => !d.t || !d.t.items).map((d) => d.date), waterDays: wet.length, avg: { ...(Object.fromEntries(NUTRIENTS.map((k) => [k, mean(k)])) as Nutrients), water: wet.length ? Math.round(wet.reduce((s, d) => s + d.t!.water, 0) / wet.length) : null } }
}
/** Suggested from the clock, always changeable. */
export function mealAt(at: number, tz = zone()) {
  let h = new Date(at).getHours(); try { h = +new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(at) % 24 } catch { /* device clock */ }
  return h < 4 ? 'late-night snack' : h < 10 ? 'breakfast' : h < 12 ? 'morning snack' : h < 15 ? 'lunch' : h < 19 ? 'evening snack' : h < 22 ? 'dinner' : 'late-night snack'
}
