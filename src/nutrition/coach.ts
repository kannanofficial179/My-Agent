/** What the records say: summaries, suggestions, streaks and encouragement. Every sentence comes from logged data, and none of it praises eating less. */
import { dateIn, dayTotals, daysBack, mealAt, period, shiftDay, type DayTotals } from './calc'
import type { Catalogue } from './foods'
import { maker, contains, dietAllows } from './plan'
import type { Targets } from './targets'
import type { Food, LogEntry, Meal, Profile } from './types'

export interface Suggestion { food: Food; qty: number; unit: string; why: string }
const FOR = { protein: ['chana-sundal', 'moong-sundal', 'kollu-sundal', 'egg-podimas', 'kootu', 'fish-fry', 'pepper-chicken', 'palak-paneer', 'sprouts-salad', 'curd', 'dal-tadka', 'pesarattu', 'adai', 'peanut-sundal'], fibre: ['chana-sundal', 'keerai-masiyal', 'karamani-sundal', 'avarakkai-poriyal', 'murungai-poriyal', 'vazhaithandu-poriyal', 'ragi-dosa', 'sprouts-salad'], iron: ['murungai-poriyal', 'kollu-rasam', 'keerai-masiyal', 'ragi-koozh', 'chana-sundal', 'ellu-rice'], calcium: ['ragi-koozh', 'ragi-malt', 'curd', 'neer-mor', 'murungai-poriyal', 'ragi-dosa'] }
const FRUIT = ['iE028', 'iE012', 'iE049', 'iE021', 'iE047']
/** A few local foods that would add what today is short of. Nothing is suggested against an allergy, diet or dislike. */
export function suggest(cat: Catalogue, p: Profile, t: Targets, today: DayTotals, o: { limit?: number; recent?: string[] } = {}): Suggestion[] {
  const gap = (k: 'protein' | 'fibre' | 'iron' | 'calcium') => { const v = today[k]; return v === null && today.items ? 0 : 1 - (v ?? 0) / Math.max(1, t[k].low ?? t[k].goal) }, needs = (['protein', 'fibre', 'iron', 'calcium'] as const).map((k) => ({ k, g: gap(k) })).filter((x) => x.g > 0.15).sort((a, b) => b.g - a.g)
  const out: Suggestion[] = [], no = [...p.allergies, ...p.avoid], seen = new Set(o.recent ?? [])
  for (let round = 0; round < 3 && out.length < (o.limit ?? 3); round++) for (const { k } of needs) {
    const f = FOR[k].map((id) => cat.byId.get(`d${id}`)!).filter((x) => !out.some((y) => y.food.id === x.id) && dietAllows(cat.dishes.get(x.id.slice(1))!, p.diet) && !contains(cat, x, no) && (p.budget !== 'low' || cat.dishes.get(x.id.slice(1))!.cost === 1)).sort((a, b) => +seen.has(a.id) - +seen.has(b.id))[0]
    if (!f) continue; const por = f.portions[0], v = (f.per100[k] ?? 0) * por.grams / 100, unit = k === 'protein' || k === 'fibre' ? 'g' : 'mg'
    out.push({ food: f, qty: 1, unit: por.unit, why: `One ${por.unit} adds about ${v < 10 ? Math.round(v * 10) / 10 : Math.round(v)} ${unit} of ${k}, which is the part of today furthest from your ${t[k].basis === 'reference' ? 'reference' : 'target'}.` }); if (out.length >= (o.limit ?? 3)) break
  }
  if (out.length < (o.limit ?? 3)) { const f = FRUIT.map((id) => cat.byId.get(id)!).find((x) => !contains(cat, x, no)); if (f) out.push({ food: f, qty: 1, unit: f.portions[0].unit, why: 'An easy, local way to add fruit to the day.' }) }
  return out.slice(0, o.limit ?? 3)
}
export function nextMealIdea(cat: Catalogue, p: Profile, t: Targets, meal: Meal, recent: string[], seed = Date.now()) { return maker(cat, p, t, { seed, recent }).meal(dateIn(Date.now()), meal === 'late-night snack' ? 'evening snack' : meal, []) }

/** Facts about one day, then one thing for tomorrow. Missing records are named, never read as "you ate nothing". */
export function dayStory(p: Profile, t: Targets, d: DayTotals, tone: 'today' | 'past' = 'today'): { facts: string[]; tomorrow: string | null; caution: string[] } {
  const facts: string[] = [], caution: string[] = []; if (!d.entries) return { facts: ['Nothing is logged for this day, so there is nothing to sum up.'], tomorrow: null, caution }
  if (d.items) {
    if (!p.hideCalories && d.kcal !== null) facts.push(`${d.kcal.toLocaleString('en-IN', { maximumFractionDigits: 0 })} kcal logged${t.kcal ? `, with a daily guide of about ${t.kcal.goal.toLocaleString('en-IN')}` : ''}.`)
    if (d.protein !== null) facts.push(`${Math.round(d.protein)} g of protein and ${d.fibre === null ? 'an unknown amount' : `${Math.round(d.fibre)} g`} of fibre.`)
  } else facts.push('No food is logged for this day.')
  facts.push(d.water ? `${d.water.toLocaleString('en-IN')} ml of plain water${d.drinks ? ` and ${d.drinks.toLocaleString('en-IN')} ml of other drinks` : ''}.` : 'No plain water is logged.')
  if (d.sodium !== null && d.sodium > t.sodium.goal) caution.push(`Sodium is about ${Math.round(d.sodium).toLocaleString('en-IN')} mg from what was logged; the general advice is to stay under ${t.sodium.goal.toLocaleString('en-IN')} mg. Pickle, appalam, podi and hotel gravies add most of it.`)
  if (t.satfat && d.satfat !== null && d.satfat > t.satfat.goal * 1.2) caution.push(`Saturated fat is about ${Math.round(d.satfat)} g, above the general guide of ${t.satfat.goal} g. Coconut, ghee and butter are the usual sources.`)
  if (!p.hideCalories && t.kcal && d.kcal !== null && d.kcal > t.kcal.goal * 1.25) caution.push('Energy is well above your usual guide. One day matters little; the week tells you more.')
  // Only a day that looks fully logged can be called low, and it is said with care, never as praise.
  if (tone === 'past' && d.kcal !== null && d.meals >= 3 && d.kcal < 900 && !t.minor) caution.push('Very little food is logged for this day. If that is really all you ate, please eat enough today, and talk to someone you trust if eating feels hard.')
  const low = (k: 'protein' | 'fibre') => d[k] !== null && d[k]! < (t[k].low ?? t[k].goal * 0.8)
  const tomorrow = !d.items ? null : low('protein') ? `Tomorrow, a katori of sundal, dal${p.diet === 'nonveg' ? ', egg or fish' : p.diet === 'eggetarian' ? ' or an egg' : p.diet === 'vegan' ? ' or tofu' : ' or paneer'} with one meal would bring protein up.` : low('fibre') ? 'Tomorrow, keerai or a poriyal with lunch and one whole fruit would bring fibre up.' : d.water < t.water.goal * 0.6 ? 'Tomorrow, keep a bottle of water where you sit.' : 'Tomorrow, more of the same with a different vegetable keeps it varied.'
  return { facts, tomorrow, caution }
}

export interface Streak { now: number; best: number }
/** Days in a row; today may still be open. */
export function streak(good: Set<string>, today = dateIn(Date.now())): Streak {
  let now = 0; for (let d = good.has(today) ? today : shiftDay(today, -1); good.has(d); d = shiftDay(d, -1)) now++
  let best = 0, run = 0, last = ''; for (const d of [...good].sort()) { run = last && shiftDay(last, 1) === d ? run + 1 : 1; best = Math.max(best, run); last = d }
  return { now, best }
}
export function streaks(logs: LogEntry[], t: Targets, today = dateIn(Date.now())) {
  const food = new Set(logs.filter((e) => e.type !== 'WATER').map((e) => e.date)), ml = new Map<string, number>(); for (const e of logs) if (e.type === 'WATER') ml.set(e.date, (ml.get(e.date) ?? 0) + (e.ml ?? 0))
  return { food: streak(food, today), water: streak(new Set([...ml].filter(([, v]) => v >= t.water.goal * 0.9).map(([d]) => d)), today) }
}
export interface Score { score: number; parts: { label: string; got: number; of: number; how: string }[] }
/** How steady the last seven days of logging were. It says nothing about weight or about eating less. */
export function consistency(logs: LogEntry[], t: Targets, today = dateIn(Date.now())): Score | null {
  const r = period(logs, daysBack(7, today)); if (!r.logged && !r.waterDays) return null
  const near = r.days.filter((d) => d.t && d.t.items && d.t.protein !== null && d.t.protein >= (t.protein.low ?? t.protein.goal) * 0.9).length, water = r.days.filter((d) => d.t && d.t.water >= t.water.goal * 0.8).length, groups = new Set(logs.filter((e) => r.days.some((d) => d.date === e.date)).flatMap((e) => e.items.map((i) => i.foodId))).size
  const parts = [{ label: 'Days with food logged', got: r.logged, of: 7, how: '40 points' }, { label: 'Days near your water goal', got: water, of: 7, how: '20 points' }, { label: 'Days that reached protein', got: near, of: 7, how: '20 points' }, { label: 'Different foods', got: Math.min(20, groups), of: 20, how: '20 points' }], w = [40, 20, 20, 20]
  return { score: Math.round(parts.reduce((s, p, i) => s + p.got / p.of * w[i], 0)), parts }
}
export interface Badge { id: string; title: string; how: string; got: number; of: number }
/** Earned by noticing, drinking, cooking and variety. None is about weight, calories or going without. */
export function badges(logs: LogEntry[], t: Targets, plansDone = 0): Badge[] {
  const s = streaks(logs, t), foods = new Set(logs.flatMap((e) => e.items.map((i) => i.foodId))), greens = logs.filter((e) => e.items.some((i) => /keerai|spinach|greens|murungai/i.test(i.name))).length, millet = logs.filter((e) => e.items.some((i) => /ragi|kambu|samai|varagu|millet|koozh/i.test(i.name))).length
  const b = (id: string, title: string, how: string, got: number, of: number): Badge => ({ id, title, how, got: Math.min(got, of), of })
  return [b('first', 'First entry', 'Log anything you ate or drank', logs.length, 1), b('week', 'A week of noticing', 'Log food seven days in a row', s.food.best, 7), b('water', 'Well watered', 'Reach your water goal three days in a row', s.water.best, 3), b('variety', 'Many plates', 'Log 25 different foods', foods.size, 25), b('greens', 'Keerai friend', 'Have greens five times', greens, 5), b('millet', 'Millet table', 'Have millets five times', millet, 5), b('plan', 'Cooked the plan', 'Complete five planned meals', plansDone, 5)]
}
const LINES: Record<string, string[]> = {
  start: ['Begin with whatever is in front of you. One tumbler of water counts.', 'You don’t have to log everything. One honest entry is a good start.', 'Your plate, your pace. Add the next thing you eat.'],
  going: ['You’re paying attention today, and that is most of the work.', 'Small, ordinary meals add up to a good week.', 'Good food doesn’t have to be fancy. Sambar and a poriyal do a lot.'],
  water: ['A glass of water now would be a kind thing to do for yourself.', 'Keep the tumbler close and the rest looks after itself.'],
  streak: ['{n} days in a row of noticing what you eat. Rest days are fine too.', '{n} days running. That is a habit forming.'],
  back: ['Good to see you again. Yesterday doesn’t need catching up.', 'Nothing was logged yesterday, and that is fine. Start from here.'],
}
export function motivation(logs: LogEntry[], t: Targets, now = Date.now()): string {
  const today = dateIn(now), d = dayTotals(logs, today), s = streaks(logs, t, today).food.now, y = logs.some((e) => e.date === shiftDay(today, -1)), hour = new Date(now).getHours()
  const kind = s >= 3 ? 'streak' : !d.entries ? (logs.length && !y ? 'back' : 'start') : hour >= 12 && d.water < t.water.goal * 0.4 ? 'water' : 'going', l = LINES[kind]
  return l[[...today].reduce((a, c) => a + c.charCodeAt(0), 0) % l.length].replace('{n}', String(s))
}
/** Plain observations over a week or month, with the days that have no records said out loud. */
export function insights(logs: LogEntry[], t: Targets, dates: string[], p: Profile): string[] {
  const r = period(logs, dates), out: string[] = []; if (!r.logged && !r.waterDays) return ['Nothing is logged in this period yet.']
  out.push(`Food is logged on ${r.logged} of ${dates.length} days.${r.missing.length ? ' Averages use only the logged days.' : ''}`)
  if (r.logged < 3) { out.push('With fewer than three days logged, patterns would be a guess, so none are shown.'); return out }
  const say = (k: 'protein' | 'fibre', label: string) => { const v = r.avg[k]; if (v !== null) out.push(`${label} averaged ${Math.round(v)} g a day; your ${t[k].basis === 'reference' ? 'reference' : 'guide'} is ${t[k].low ? `${t[k].low} to ${t[k].high}` : t[k].goal} g.`) }
  say('protein', 'Protein'); say('fibre', 'Fibre'); if (r.avg.sodium !== null && r.avg.sodium > t.sodium.goal) out.push(`Sodium averaged ${Math.round(r.avg.sodium).toLocaleString('en-IN')} mg, above the general limit of ${t.sodium.goal.toLocaleString('en-IN')} mg.`)
  if (r.avg.water !== null) out.push(`Water averaged ${r.avg.water.toLocaleString('en-IN')} ml on the ${r.waterDays} ${r.waterDays === 1 ? 'day' : 'days'} it was logged.`)
  const inside = logs.filter((e) => dates.includes(e.date)), count = new Map<string, number>(); for (const i of inside.flatMap((e) => e.items)) count.set(i.name, (count.get(i.name) ?? 0) + 1)
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([, n]) => n > 1); if (top.length) out.push(`Most often: ${top.map(([n, c]) => `${n} (${c} times)`).join(', ')}.`)
  const veg = new Set(inside.filter((e) => e.items.some((i) => /poriyal|kootu|keerai|avial|salad|sambar|gourd|beans|carrot|cabbage|beetroot|vegetable/i.test(i.name))).map((e) => e.date)).size; if (veg < r.logged) out.push(`Vegetables or greens appear on ${veg} of the ${r.logged} logged days.`)
  if (!p.hideCalories && r.avg.kcal !== null) out.splice(1, 0, `Energy averaged ${Math.round(r.avg.kcal).toLocaleString('en-IN')} kcal a day${t.kcal ? `; your guide is about ${t.kcal.goal.toLocaleString('en-IN')}` : ''}.`)
  return out
}
export { mealAt }
