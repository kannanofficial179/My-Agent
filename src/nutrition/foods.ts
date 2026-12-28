/** The food catalogue: USDA, the Indian tables, dishes worked out from recipes, and the person's own foods, searched as one. */
import { CONTAINS, DISHES, INGREDIENTS, KINDS, dishCategories, dishCuisine, type Category, type Cuisine, type Dish, type Ingredient } from './data/dishes'
import { EMPTY, NUTRIENTS, type Food, type Nutrients, type Portion, type Style } from './types'
import { isTamil, near, plain, sound } from './words'

type Raw = [number | string, string, string, string, (number | null)[], string, number, (1 | string)?]
interface Indexed { food: Food; names: string[]; tokens: string[]; sounds: string[]; soundNames: string[]; raw: boolean; /** "Pizza, cheese" is a pizza. */ head: string; main: Set<string> }
export interface Catalogue { byId: Map<string, Food>; dishes: Map<string, Dish>; list: Indexed[] }

const portionsOf = (s: string): Portion[] => s ? s.split('|').map((p) => { const i = p.lastIndexOf('='); return { unit: p.slice(0, i), grams: +p.slice(i + 1) } }).filter((p) => p.grams > 0) : []
/** Meat, fish, eggs and milk have no fibre; some tables leave that blank. */
const NO_FIBRE = new Set(['egg', 'fish', 'chicken', 'meat', 'milk', 'fat'])
const values = (v: (number | null)[], group: string): Nutrients => Object.fromEntries(NUTRIENTS.map((k, i) => [k, v[i] ?? (k === 'fibre' && NO_FIBRE.has(group) ? 0 : null)])) as Nutrients
const LIQUID = new Set(['coffee', 'tea', 'juice', 'milk', 'drink', 'alcohol'])
/** Added by the cook, so it differs most from kitchen to kitchen. */
const ADDED = new Set<Ingredient>(['oil', 'sesameOil', 'coconutOil', 'ghee', 'butter', 'cream', 'coconut', 'coconutMilk', 'sugar', 'jaggery', 'cashew'])
export const STYLE: Record<Style, { by: number; label: string }> = { light: { by: 0.55, label: 'Little oil or sugar' }, usual: { by: 1, label: 'Usual' }, rich: { by: 1.6, label: 'Rich, hotel style' } }

export const madeOf = (d: Dish) => d.made.split(', ').map((p) => { const i = p.lastIndexOf(' '); return { key: p.slice(0, i), grams: +p.slice(i + 1) } })
const ingredientId = (k: Ingredient) => { const [id] = INGREDIENTS[k]; return typeof id === 'number' ? `u${id}` : `i${id}` }

/** A dish's values per 100 g of the finished food, from its ingredients. */
function cook(d: Dish, foods: Map<string, Food>, dishes: Map<string, Dish>, by = 1): Nutrients {
  const sum = Object.fromEntries(NUTRIENTS.map((k) => [k, 0])) as Record<string, number | null>; let weight = d.yields
  for (const { key, grams } of madeOf(d)) {
    if (key.startsWith('@')) { const sub = dishes.get(key.slice(1)); if (!sub) throw new Error(`No dish ${key}`); const n = cook(sub, foods, dishes, by); for (const k of NUTRIENTS) sum[k] = add(sum[k], n[k], grams); continue }
    const f = foods.get(ingredientId(key as Ingredient)); if (!f) throw new Error(`No food for ${key}`)
    const g = ADDED.has(key as Ingredient) && madeOf(d).length > 1 ? grams * by : grams; weight += g - grams
    // A spoon of spice with a gap in the table must not blank the whole dish; a main ingredient does.
    for (const k of NUTRIENTS) sum[k] = f.per100[k] === null && g / d.yields < 0.06 ? sum[k] : add(sum[k], f.per100[k], g)
  }
  const out = Object.fromEntries(NUTRIENTS.map((k) => [k, sum[k] === null ? null : round((sum[k] as number) / weight * 100)])) as Nutrients
  // Heat destroys some of these, and no table says how much for a home kitchen.
  return d.raw ? out : { ...out, vitC: null, folate: null }
}
const add = (a: number | null, per100: number | null, grams: number) => (a === null || per100 === null ? null : a + per100 * grams / 100)
const round = (n: number) => Math.round(n * 100) / 100

/** Reads as a plain ingredient or fruit instead of "Milk, NFS". */
const NICE: Record<string, { name: string; also?: string }> = { u2705385: { name: 'Whole milk' }, u2709784: { name: 'Cucumber, raw' } }
let ready: Promise<Catalogue> | null = null
export const catalogue = () => (ready ??= build().catch((e) => { ready = null; throw e }))
async function build(): Promise<Catalogue> {
  const [usda, indian] = await Promise.all([import('./data/foods.json?raw'), import('./data/indian.json?raw')])
  return assemble(JSON.parse(usda.default) as Raw[], JSON.parse(indian.default) as Raw[])
}
export function assemble(usda: Raw[], indian: Raw[]): Catalogue {
  const byId = new Map<string, Food>(), dishes = new Map(DISHES.map((d) => [d.id, d])), list: Indexed[] = []
  for (const [id, name, also, group, v, p, usual] of usda) {
    const fid = `u${id}`
    byId.set(fid, { id: fid, name: NICE[fid]?.name ?? name, also: also ? also.split(/; ?/) : [], group, source: 'usda', cuisine: 'world', per100: values(v, group), portions: portionsOf(p), usual: usual || 100, liquid: LIQUID.has(group) })
  }
  for (const [id, name, also, group, v, p, usual, ta] of indian) {
    const fid = `i${id}`, tamil = typeof ta === 'string' && ta ? ta : undefined
    byId.set(fid, { id: fid, name, ta: tamil?.split(', ')[0], also: [...(also ? also.split(/, ?/) : []), ...(tamil ? tamil.split(', ') : [])], group, source: 'ifct', cuisine: tamil ? 'tamil' : 'indian', per100: values(v, group), portions: portionsOf(p), usual: usual || 100, liquid: LIQUID.has(group) })
  }
  for (const d of DISHES) {
    const also = d.also.split(', '), portions = portionsOf(d.portions)
    byId.set(`d${d.id}`, { id: `d${d.id}`, name: d.name, ta: also.find(isTamil), also, group: d.group, source: 'recipe', cuisine: dishCuisine(d), per100: cook(d, byId, dishes), portions, usual: portions[0].grams, liquid: d.slot === 'drink', ingredients: madeOf(d).map(({ key, grams }) => ({ name: key.startsWith('@') ? dishes.get(key.slice(1))!.name : INGREDIENTS[key as Ingredient][1], grams })), allergens: allergensOf(d, dishes) })
  }
  for (const f of byId.values()) list.push(index(f))
  return { byId, dishes, list }
}
export function index(food: Food): Indexed {
  const names = [food.name, ...food.also].map(plain).filter(Boolean), local = food.cuisine !== 'world' || food.source === 'custom'
  const tokens = [...new Set(names.flatMap((n) => n.split(' ')))]
  return { food, names, tokens, sounds: local ? [...new Set(tokens.map(sound).filter((t) => t.length > 1))] : [], soundNames: local ? names.map((n) => n.split(' ').map(sound).join(' ')) : [], raw: /\braw\b/i.test(food.name), head: plain(food.name.split(/,| \(/)[0]), main: new Set(plain(food.name).split(' ')) }
}
export function allergensOf(d: Dish, dishes: Map<string, Dish>): string[] {
  return [...new Set(madeOf(d).flatMap(({ key }) => key.startsWith('@') ? allergensOf(dishes.get(key.slice(1))!, dishes) : CONTAINS[key as Ingredient] ?? []))]
}
/** The same dish made with less or more oil, ghee, coconut and sugar. */
export function styled(cat: Catalogue, foodId: string, style: Style): Nutrients | null {
  const d = foodId.startsWith('d') ? cat.dishes.get(foodId.slice(1)) : undefined
  return d ? cook(d, cat.byId, cat.dishes, STYLE[style].by) : null
}
export const hasStyle = (cat: Catalogue, foodId: string): boolean => {
  const d = foodId.startsWith('d') ? cat.dishes.get(foodId.slice(1)) : undefined
  return !!d && madeOf(d).length > 1 && madeOf(d).some(({ key }) => key.startsWith('@') ? hasStyle(cat, `d${key.slice(1)}`) : ADDED.has(key as Ingredient))
}
export const kindsOf = (cat: Catalogue, foodId: string): Food[] => { const id = foodId.slice(1), all = foodId.startsWith('d') ? Object.values(KINDS).find((k) => k.includes(id)) : undefined; return all ? all.filter((x) => x !== id).map((x) => cat.byId.get(`d${x}`)!).filter(Boolean) : [] }

// ------------------------------------------------------------ search
export const DEFAULT_CUISINES: Cuisine[] = ['tamil', 'south', 'indian', 'world']
export const CUISINE_NAME: Record<Cuisine, string> = { tamil: 'Tamil Nadu', south: 'South Indian', indian: 'Other Indian', world: 'International' }
/** Words around a food that say nothing about which food it is. */
const FILLER = new Set(['a', 'an', 'the', 'of', 'some', 'with', 'and', 'fresh', 'plain', 'one'])

/** Best matches first. The person's cuisine order decides between foods that match the words equally well. */
export function search(cat: Catalogue, query: string, opts: { limit?: number; cuisines?: Cuisine[]; own?: Food[]; recent?: Set<string>; category?: Category } = {}): Food[] {
  const q = plain(query), limit = opts.limit ?? 30, order = [...new Set([...(opts.cuisines ?? []), ...DEFAULT_CUISINES])]
  const pool = opts.own?.length ? [...opts.own.map(index), ...cat.list] : cat.list
  const boost = (f: Food) => (3 - order.indexOf(f.cuisine)) * 5 + (opts.recent?.has(f.id) ? 8 : 0) + (f.source === 'custom' ? 12 : 0)
  if (!q) return opts.category ? browse(cat, opts.category, opts.cuisines).slice(0, limit) : []
  const words = q.split(' ').filter((w) => !FILLER.has(w)), asked = words.length ? words : q.split(' '), heard = asked.map(sound), heardAll = heard.join(' ')
  const found: { f: Food; s: number }[] = []
  // "coffee" sounds like "gobi": once a word is a real food name, foods that only sound like it step back.
  const known = !isTamil(q) && cat.list.some((x) => x.food.cuisine !== 'world' ? x.names.includes(q) : x.head === q)
  for (const x of pool) {
    if (opts.category && !categoriesOf(cat, x.food).includes(opts.category)) continue
    let s = score(x, asked.join(' '), asked, known ? asked.map(() => '') : heard, known ? '' : heardAll)
    if (!s && known && x.sounds.length) { s = score(x, asked.join(' '), asked, heard, heardAll) - 38; if (s < 20) s = 0 }
    if (s > 0) found.push({ f: x.food, s: s + boost(x.food) - Math.min(8, x.food.name.length / 12) + (/, (NFS|white|cooked)$/.test(x.food.name) ? 3 : 0) - (x.raw && !/\braw\b/.test(q) && ['veg', 'legume', 'grain', 'fish', 'chicken', 'meat'].includes(x.food.group) ? 1.5 : 0) })
  }
  return found.sort((a, b) => b.s - a.s || a.f.name.length - b.f.name.length).slice(0, limit).map((r) => r.f)
}
function score(x: Indexed, q: string, words: string[], heard: string[], heardAll: string): number {
  const world = x.food.cuisine === 'world' && x.food.source !== 'custom', at = x.names.indexOf(q); if (at === 0 || (at > 0 && !world)) return 100 - Math.min(at, 4)
  // "tomatoes" is "tomato"; "breads" is "bread"
  const one = q.replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/([^s])s$/, '$1'); if (one !== q && x.names.includes(one) && !world) return 97
  if (x.head === q || x.head === one || x.head === `${one}s`) return 88
  if (at > 0) return 66
  const said = x.soundNames.indexOf(heardAll); if (said >= 0 && heardAll.length > 2) return 90 - Math.min(said, 4)
  let sum = 0
  for (let i = 0; i < words.length; i++) {
    const w = words[i], stem = w.length > 3 ? w.replace(/(es|s)$/, '') : w; let best = 0
    if (x.main.has(w) || x.main.has(stem)) best = 1
    else if (x.tokens.includes(w) || x.tokens.includes(stem)) best = world ? 0.45 : 0.95
    else if (w.length > 1 && x.tokens.some((t) => t.startsWith(stem))) best = world ? 0.4 : 0.8
    else if (heard[i].length > 2 && x.sounds.length) best = x.sounds.includes(heard[i]) ? 0.9 : x.sounds.some((t) => t.startsWith(heard[i])) ? 0.7 : x.sounds.some((t) => near(t, heard[i])) ? 0.55 : 0
    if (!best) return 0
    sum += best
  }
  const starts = x.names.some((n) => n.startsWith(words[0])) || (!!heard[0] && x.soundNames.some((n) => n.startsWith(heard[0])))
  return 45 + 25 * (sum / words.length) + (starts ? 8 : 0)
}
/** The food a phrase names, and whether it is certain enough to log after one confirmation. */
export function identify(cat: Catalogue, phrase: string, opts: Parameters<typeof search>[2] = {}): { food: Food; sure: boolean; others: Food[] } | null {
  const found = search(cat, phrase, { ...opts, limit: 5 }); if (!found.length) return null
  const q = plain(phrase).split(' ').filter((w) => !FILLER.has(w)).join(' ') || plain(phrase), one = q.replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/([^s])s$/, '$1'), x = index(found[0]), heard = q.split(' ').map(sound).join(' ')
  const sure = x.names.includes(q) || x.names.includes(one) || x.head === q || x.head === one || (heard.length > 2 && (x.soundNames.includes(heard) || x.soundNames.includes(one.split(' ').map(sound).join(' ')) || x.soundNames.some((n) => near(n, heard))))
  return { food: found[0], sure, others: found.slice(1) }
}
export function categoriesOf(cat: Catalogue, f: Food): Category[] {
  if (f.id.startsWith('d')) return dishCategories(cat.dishes.get(f.id.slice(1))!)
  const g = f.group
  return g === 'fruit' ? ['Fruits'] : g === 'veg' ? ['Vegetables'] : ['egg', 'chicken', 'meat', 'fish'].includes(g) ? ['Egg, chicken, mutton and fish'] : g === 'legume' ? ['Vegetarian protein'] : g === 'dairy' && /paneer/i.test(f.name) ? ['Vegetarian protein'] : LIQUID.has(g) ? ['Drinks'] : g === 'nut' || g === 'snack' ? ['Snacks and sundal'] : g === 'sweet' ? ['Sweets'] : []
}
export function browse(cat: Catalogue, category: Category, cuisines?: Cuisine[]): Food[] {
  const order = [...new Set([...(cuisines ?? []), ...DEFAULT_CUISINES])]
  return cat.list.map((x) => x.food).filter((f) => categoriesOf(cat, f).includes(category)).sort((a, b) => order.indexOf(a.cuisine) - order.indexOf(b.cuisine) || (a.source === 'recipe' ? 0 : 1) - (b.source === 'recipe' ? 0 : 1) || a.name.localeCompare(b.name))
}
export const displayName = (f: { name: string; ta?: string }, lang: 'both' | 'english' | 'tamil' = 'both') => !f.ta || lang === 'english' ? f.name : lang === 'tamil' ? f.ta : `${f.name} · ${f.ta}`

// ------------------------------------------------------------ amounts
const ML: Record<string, number> = { ml: 1, l: 1000, cup: 240, glass: 250, tumbler: 150, mug: 300, bottle: 500, katori: 150, ladle: 60, tablespoon: 15, teaspoon: 5 }
const SAME: [RegExp, string][] = [
  [/^(g|gm|gms|gram|grams|கிராம்)$/, 'g'], [/^(kg|kgs|kilo|kilos|kilogram|kilograms|கிலோ)$/, 'kg'], [/^(ml|mls|millilit(?:re|er)s?|மில்லி)$/, 'ml'], [/^(l|lit(?:re|er)s?|ltr|லிட்டர்)$/, 'l'],
  [/^(katori|katoris|kinnam|kinni|கிண்ணம்|small bowls?)$/, 'katori'], [/^(bowls?)$/, 'bowl'], [/^(cups?|கப்)$/, 'cup'], [/^(glass|glasses|clas|கிளாஸ்|டம்ளர்கள்)$/, 'glass'], [/^(tumblers?|டம்ளர்)$/, 'tumbler'], [/^(mugs?)$/, 'mug'], [/^(bottles?|பாட்டில்)$/, 'bottle'],
  [/^(ladles?|karandi|karandis|கரண்டி|scoops?)$/, 'ladle'], [/^(tablespoons?|tbsp|big spoons?)$/, 'tablespoon'], [/^(teaspoons?|tsp|spoons?|ஸ்பூன்|தேக்கரண்டி)$/, 'teaspoon'], [/^(handfuls?|kaipidi|கைப்பிடி)$/, 'handful'], [/^(plates?|தட்டு)$/, 'plate'], [/^(slices?)$/, 'slice'], [/^(pieces?|pcs?|nos?|துண்டு|numbers?)$/, 'piece'], [/^(servings?|portions?|helpings?)$/, 'serving'],
]
export const unitOf = (word: string): string => { const w = word.toLowerCase().trim(); return SAME.find(([re]) => re.test(w))?.[1] ?? w }
/** Grams for an amount, or null when this food has no known weight for that unit: the app then asks instead of guessing. */
export function gramsFor(food: Food, qty: number, unit: string, mine?: Map<string, number>): number | null {
  const u = unitOf(unit); if (!(qty > 0)) return null
  if (u === 'g') return qty; if (u === 'kg') return qty * 1000
  const own = mine?.get(`${food.id}|${u}`); if (own) return qty * own
  if (u === 'ml' || u === 'l') return food.liquid || ['soup', 'dairy', 'fat'].includes(food.group) || food.portions.some((p) => /cup|ladle|bowl|glass/.test(p.unit)) ? qty * ML[u] : null
  const p = food.portions.find((x) => x.unit === u) ?? (u === 'katori' ? food.portions.find((x) => x.unit === 'small bowl') : u === 'bowl' ? food.portions.find((x) => /bowl/.test(x.unit)) : undefined)
    ?? (['piece', 'medium', 'whole'].includes(u) ? food.portions.find((x) => /^(medium|piece|whole|\d+ medium|item|fruit)\b/.test(x.unit)) : undefined) ?? food.portions.find((x) => x.unit.replace(/,.*| \(.*/, '') === u)
  if (p) return qty * p.grams
  if (food.liquid && ML[u]) return qty * ML[u]
  if (u === 'serving' && food.usual) return qty * food.usual
  if ((u === 'teaspoon' || u === 'tablespoon') && (food.portions.length || food.liquid)) { const cup = food.portions.find((x) => /^cup/.test(x.unit)); return cup ? qty * cup.grams * ML[u] / 240 : null }
  return null
}
/** "2 dosa" with no unit counts pieces, but only for food that comes in pieces. */
export const countUnit = (food: Food): string | null => food.portions.find((p) => /^(medium|piece|whole|of 1 egg|sandwich|cob|ball|egg|fruit|item|tumbler)/.test(p.unit) || (food.liquid && /^(cup|glass)/.test(p.unit)))?.unit ?? null
/** Units offered in the picker: the food's own, then weight. */
export const unitsOf = (food: Food): Portion[] => [...food.portions, ...(food.liquid ? [{ unit: 'ml', grams: 1 }] : []), { unit: 'g', grams: 1 }]
export { EMPTY }
