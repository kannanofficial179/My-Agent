/** Meal plans from the dishes in the catalogue: regional first, sized to the person's own targets, and never with something they can't or won't eat. */
import { DISHES, INGREDIENTS, dishCuisine, type Dish, type Ingredient } from './data/dishes'
import { makeItem, shiftDay, total } from './calc'
import { madeOf, type Catalogue } from './foods'
import type { Targets } from './targets'
import type { Food, Item, Meal, Plan, PlannedMeal, Profile } from './types'
import { plain, sound } from './words'

export interface PlanWish { days?: number; /** Things at home that should be used. */ have?: string[]; budget?: Profile['budget']; quick?: boolean; focus?: 'protein' | 'fibre'; diet?: Profile['diet']; cuisine?: 'tamil' | 'south' | 'indian' | 'world'; seed?: number; /** Dish ids eaten lately. */ recent?: string[] }
type Role = 'tiffin' | 'dip' | 'rice' | 'variety' | 'gravy' | 'veg' | 'protein' | 'cool' | 'snack' | 'fruit' | 'side'

const DIPS = ['tiffin-sambar', 'sambar', 'coconut-chutney', 'tomato-chutney', 'pudina-chutney', 'coriander-chutney', 'peanut-chutney'], FOR_BREAD = ['veg-kurma', 'chana-masala', 'dal-tadka', 'potato-masala', 'rajma-masala', 'palak-paneer', 'egg-curry', 'chicken-curry', 'kootu'], ALONE = new Set(['oats-porridge', 'vegetable-oats', 'millet-koozh', 'ragi-koozh', 'ragi-malt', 'peanut-toast', 'veg-sandwich', 'poha', 'arisi-kanji', 'ulundhu-kanji', 'pazhaya-sadam', 'lemon-sevai', 'omelette', 'egg-dosa'])
const ROLE: Record<Role, string[]> = {
  tiffin: ['idli', 'dosa', 'kal-dosa', 'ragi-dosa', 'millet-dosa', 'wheat-dosa', 'ragi-idli', 'adai', 'pesarattu', 'uttapam', 'pongal', 'millet-pongal', 'upma', 'semiya-upma', 'wheat-rava-upma', 'paniyaram', 'idiyappam', 'appam', 'chapati', 'poha', 'ragi-koozh', 'millet-koozh', 'ragi-malt', 'vegetable-oats', 'oats-porridge', 'egg-dosa', 'omelette', 'peanut-toast', 'veg-sandwich', 'lemon-sevai', 'kozhukattai', 'pazhaya-sadam'],
  dip: DIPS, side: FOR_BREAD, rice: ['plain-rice', 'brown-rice', 'samai-rice', 'varagu-rice', 'ragi-kali'], variety: ['lemon-rice', 'tamarind-rice', 'tomato-rice', 'coconut-rice', 'mint-rice', 'curry-leaf-rice', 'arisi-paruppu', 'bisi-bele', 'sambar-rice', 'samai-sambar', 'keerai-rice', 'veg-biryani', 'chicken-biryani', 'khichdi', 'egg-rice', 'tofu-stirfry', 'chicken-salad', 'pasta-tomato'],
  gravy: ['sambar', 'drumstick-sambar', 'dal-sambar', 'kara-kuzhambu', 'mor-kuzhambu', 'poondu-kuzhambu', 'kollu-kuzhambu', 'mochai-kuzhambu', 'sodhi', 'rasam', 'kollu-rasam', 'fish-curry', 'sardine-kuzhambu', 'nethili-kuzhambu', 'chicken-curry', 'nattu-kozhi', 'mutton-curry', 'egg-curry'],
  veg: ['beans-poriyal', 'cabbage-poriyal', 'carrot-poriyal', 'beetroot-poriyal', 'keerai-poriyal', 'murungai-poriyal', 'agathi-poriyal', 'ponnanganni-poriyal', 'avarakkai-poriyal', 'kothavarangai-poriyal', 'vazhaithandu-poriyal', 'vazhaipoo-poriyal', 'keerai-masiyal', 'kootu', 'cabbage-kootu', 'pudalangai-kootu', 'suraikkai-kootu', 'chowchow-kootu', 'peerkangai-kootu', 'avial', 'okra-fry', 'pavakkai-fry', 'kovakkai-fry'],
  protein: ['chana-sundal', 'moong-sundal', 'kollu-sundal', 'egg-podimas', 'egg-masala', 'pepper-chicken', 'fish-fry', 'nethili-fry', 'chettinad-chicken', 'palak-paneer', 'tofu-stirfry', 'kootu', 'dal-tadka'], cool: ['curd', 'neer-mor', 'cucumber-raita', 'onion-raita'],
  snack: ['chana-sundal', 'moong-sundal', 'karamani-sundal', 'kollu-sundal', 'mochai-sundal', 'peanut-sundal', 'sprouts-salad', 'masala-pori', 'cucumber-salad', 'kizhangu-boiled'], fruit: ['iE012', 'iE028', 'iE049', 'iE053', 'iE047', 'iE036', 'iE055', 'iE010', 'iE001', 'iE034', 'iE065', 'iE021'],
}
const SHARE: Record<string, number> = { breakfast: 0.27, 'morning snack': 0.07, lunch: 0.34, 'evening snack': 0.1, dinner: 0.22 }

/** Every raw ingredient of a dish with the grams in the whole recipe. */
export function rawOf(d: Dish, dishes: Map<string, Dish>, k = 1): Map<Ingredient, number> {
  const out = new Map<Ingredient, number>()
  for (const { key, grams } of madeOf(d)) if (key.startsWith('@')) { const sub = dishes.get(key.slice(1))!; for (const [i, g] of rawOf(sub, dishes, k * grams / sub.yields)) out.set(i, (out.get(i) ?? 0) + g) } else out.set(key as Ingredient, (out.get(key as Ingredient) ?? 0) + grams * k)
  return out
}
const stem = (w: string) => plain(w).replace(/ies$/, 'y').replace(/(oes|es|s)$/, (m) => (m === 'oes' ? 'o' : m === 'es' ? 'e' : ''))
const GROUPS: Record<string, string[]> = { nut: ['nuts', 'tree nuts', 'peanut', 'cashew', 'almond'], seafood: ['fish', 'shellfish', 'seafood'], 'milk product': ['dairy'], groundnut: ['peanut'], verkadalai: ['peanut'], prawn: ['shellfish'], wheat: ['gluten'], egg: ['egg'], soya: ['soy'], curd: ['dairy'], paneer: ['dairy'], lactose: ['dairy'] }
/** True when a word the person wants kept away names the food, one of its allergens, or anything in it. */
export function contains(cat: Catalogue, food: Food, words: string[]): string | null {
  const d = food.id.startsWith('d') ? cat.dishes.get(food.id.slice(1)) : undefined, inside = d ? [...rawOf(d, cat.dishes).keys()].map((k) => INGREDIENTS[k][1]) : []
  const names = [food.name, ...food.also, ...inside].map(plain), allergens = food.allergens ?? []
  for (const w of words) {
    const s = stem(w); if (!s) continue; const wanted = [s, w.toLowerCase(), ...(GROUPS[s] ?? [])]
    if (allergens.some((a) => wanted.some((x) => a === x || stem(a) === stem(x)))) return w
    if (names.some((n) => n.split(' ').some((t) => stem(t) === s) || (s.includes(' ') && n.includes(s)))) return w
    const heard = sound(s); if (heard.length > 3 && names.some((n) => n.split(' ').some((t) => sound(t) === heard))) return w
  }
  return null
}
export function dietAllows(d: Pick<Dish, 'diet'>, diet: Profile['diet']): boolean { return diet === 'nonveg' || diet === 'other' ? true : diet === 'eggetarian' ? d.diet !== 'nonveg' : diet === 'vegetarian' ? d.diet === 'vegetarian' || d.diet === 'vegan' : d.diet === 'vegan' }
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }

export interface Maker { meal(date: string, meal: Meal, used: string[]): PlannedMeal | null; /** Dishes that fit this person at all. */ allowed: Set<string> }
export function maker(cat: Catalogue, p: Profile, t: Targets, w: PlanWish = {}): Maker {
  const rand = rng(w.seed ?? 1), diet = w.diet ?? p.diet, budget = w.budget ?? p.budget, no = [...p.allergies, ...p.avoid], order = [...(w.cuisine ? [w.cuisine] : []), ...p.cuisines]
  const allowed = new Set(DISHES.filter((d) => dietAllows(d, diet) && !contains(cat, cat.byId.get(`d${d.id}`)!, no) && (budget !== 'low' || d.cost === 1) && (budget !== 'medium' || d.cost < 3) && (!w.quick || d.effort < 3)).map((d) => d.id))
  const wantProtein = w.focus === 'protein' || p.goals.some((g) => ['muscle', 'fatloss', 'endurance', 'hair'].includes(g)), wantFibre = w.focus === 'fibre' || p.goals.some((g) => ['digestion', 'weight', 'fatloss'].includes(g))
  const likes = [...p.likes, ...p.ingredients], have = w.have ?? [], recent = new Set(w.recent ?? [])
  const pick = (role: Role, used: string[], only?: (d: Dish) => boolean): Food | null => {
    const pool = ROLE[role].map((id) => cat.byId.get(/^i[A-Z]\d/.test(id) ? id : `d${id}`)!).filter((f) => { const d = f.id.startsWith('d') ? cat.dishes.get(f.id.slice(1))! : null; return d ? allowed.has(d.id) && (!only || only(d)) : !contains(cat, f, no) })
    const score = (f: Food) => {
      const d = f.id.startsWith('d') ? cat.dishes.get(f.id.slice(1)) : undefined, rank = order.indexOf(d ? dishCuisine(d) : f.cuisine), n = f.per100, k = Math.max(40, n.kcal ?? 100)
      let s = rand() * 3 - (rank < 0 ? 4 : rank) * 1.1; const times = used.filter((x) => x === f.id).length; s -= times * 6; if (recent.has(f.id)) s -= 1.2
      if (used.slice(-6).includes(f.id)) s -= 5
      if (likes.length && contains(cat, f, likes)) s += 2.2; if (have.length && contains(cat, f, have)) s += 5
      if (wantProtein) s += Math.min(3, (n.protein ?? 0) / k * 40); if (wantFibre) s += Math.min(2.5, (n.fibre ?? 0) / k * 60)
      s -= Math.min(2, (n.sodium ?? 0) / k / 12); return s
    }
    return pool.map((f) => ({ f, s: score(f) })).sort((a, b) => b.s - a.s)[0]?.f ?? null
  }
  const build = (foods: [Food | null, number][], kcal: number | null): Item[] => {
    const got = foods.filter((x): x is [Food, number] => !!x[0]).map(([f, qty]) => ({ f, qty, por: f.portions.find((q) => /^(medium|piece)$/.test(q.unit)) ?? f.portions[0] ?? { unit: 'g', grams: 100 } }))
    const base = got.reduce((s, g) => s + (g.f.per100.kcal ?? 0) * g.qty * g.por.grams / 100, 0), k = kcal && base ? Math.min(1.7, Math.max(0.55, kcal / base)) : 1
    return got.flatMap(({ f, qty, por }) => {
      const counted = /^(medium|piece|ball)$/.test(por.unit) && por.grams < 260, q = counted ? Math.max(1, Math.round(qty * k)) : Math.max(0.5, Math.round(qty * (f.group === 'veg' || /kootu|poriyal|curd|rasam|sundal/i.test(f.name) ? Math.max(1, Math.min(k, 1.3)) : k) * 2) / 2)
      const i = makeItem(cat, f, { qty: q, unit: por.unit, style: p.cooking === 'restaurant' ? undefined : 'usual' }); return i ? [i] : []
    })
  }
  const starch = (d: Food | null) => (d && /idli|paniyaram/i.test(d.name) ? 3 : d && /dosa|chapati|adai|pesarattu|idiyappam|appam|kozhukattai/i.test(d.name) ? 2 : 1)
  const meal = (date: string, m: Meal, used: string[]): PlannedMeal | null => {
    const kcal = t.kcal ? t.kcal.goal * SHARE[m] : null; let foods: [Food | null, number][]
    if (m === 'breakfast' || m === 'dinner') {
      const main = pick('tiffin', used, (d) => d.id !== (m === 'dinner' ? 'pazhaya-sadam' : '') && !(m === 'dinner' && ['oats-porridge', 'ragi-koozh', 'millet-koozh', 'ragi-malt', 'poha'].includes(d.id))), id = main?.id.slice(1) ?? ''; foods = [[main, starch(main)]]
      if (main && !ALONE.has(id)) foods.push([pick(['chapati', 'idiyappam', 'appam'].includes(id) ? 'side' : 'dip', used), 1])
      if (m === 'dinner' && wantProtein) foods.push([pick('protein', used), 1]); if (ALONE.has(id) || m === 'breakfast' && rand() < 0.4) foods.push([pick('fruit', used), 1])
    } else if (m === 'lunch') {
      const variety = rand() < 0.3 ? pick('variety', used) : null
      foods = variety ? [[variety, 1], [pick('veg', used), 1], [pick('cool', used), 1]] : [[pick('rice', used), 1], [pick('gravy', used), 1], [pick('veg', used), 1], [pick('cool', used), 1]]
      if (wantProtein) foods.push([pick('protein', used, (d) => d.id !== 'tofu-stirfry' || !!variety), 1])
    } else foods = m === 'morning snack' ? [[pick('fruit', used), 1]] : [[pick('snack', used), 1]]
    const seen = new Set<string>(), items = build(foods.filter(([f]) => f && !seen.has(f.id) && seen.add(f.id)), kcal); if (!items.length) return null
    used.push(...items.map((i) => i.foodId)); const n = total(items)
    const why = [n.protein && n.protein >= 8 ? `about ${Math.round(n.protein)} g of protein` : '', n.fibre && n.fibre >= 3 ? `${Math.round(n.fibre)} g of fibre` : ''].filter(Boolean)
    const used2 = have.length ? items.filter((i) => contains(cat, cat.byId.get(i.foodId)!, have)).map((i) => i.name) : []
    return { id: `${date}:${m}`, meal: m, name: items.map((i) => i.name.replace(/, (plain|cooked)$/, '')).join(', '), items, state: 'planned', why: [why.length ? `Gives ${why.join(' and ')}.` : m.includes('snack') ? 'A light, local snack.' : 'Home-style and easy to prepare.', used2.length ? 'Uses what you have at home.' : ''].filter(Boolean).join(' ') }
  }
  return { meal, allowed }
}
export function makePlan(cat: Catalogue, p: Profile, t: Targets, start: string, w: PlanWish = {}): Omit<Plan, 'owner' | 'kind' | 'updatedAt'> {
  const days = Math.min(14, Math.max(1, w.days ?? 7)), seed = w.seed ?? Math.floor(Math.random() * 2 ** 31), m = maker(cat, p, t, { ...w, seed }), used: string[] = [], meals: Meal[] = ['breakfast', 'morning snack', 'lunch', 'evening snack', 'dinner']
  return { id: `plan:${start}:${seed.toString(36)}`, createdAt: Date.now(), saved: false, bought: [], days: Array.from({ length: days }, (_, i) => { const date = shiftDay(start, i); return { date, meals: meals.flatMap((x) => { const r = m.meal(date, x, used); return r ? [r] : [] }) } }) }
}
/** Another idea for one meal, different from everything already in the plan where possible. */
export function another(cat: Catalogue, p: Profile, t: Targets, plan: Pick<Plan, 'days'>, date: string, mealId: string, w: PlanWish = {}): PlannedMeal | null {
  const old = plan.days.flatMap((d) => d.meals).find((x) => x.id === mealId); if (!old) return null
  const used = plan.days.flatMap((d) => d.meals.flatMap((x) => x.items.map((i) => i.foodId))); let last: PlannedMeal | null = null
  for (let i = 0; i < 6; i++) { last = maker(cat, p, t, { ...w, seed: (w.seed ?? Date.now()) + i * 97 }).meal(date, old.meal, [...used, ...old.items.map((x) => x.foodId)]); if (last && last.name !== old.name) return { ...last, id: old.id } }
  return last && last.name !== old.name ? { ...last, id: old.id } : null
}

export interface ShopLine { id: string; name: string; grams: number; group: 'Grains and dals' | 'Vegetables and greens' | 'Fruit' | 'Milk, eggs, meat and fish' | 'Oil, nuts and coconut' | 'Spices and other' }
const SECTION = (k: string): ShopLine['group'] => /rice|idliRice|urad|moong|toor|chana|cowpea|masoor|rajma|rava|atta|maida|besan|semiya|millet|oats|flour|ragi|kambu|samai|varagu|cholam|aval|pori|wheat|kollu|mochai|bread/i.test(k) ? 'Grains and dals' : /milk$|curd|paneer|egg$|chicken|mutton|fish|prawn|tofu|khoa|cream|sardine|nethili|crab|Hen/.test(k) ? 'Milk, eggs, meat and fish' : /oil|ghee|butter|coconut|cashew|peanut|sesame|almond/i.test(k) ? 'Oil, nuts and coconut' : /salt|sugar|jaggery|mustard|cumin|turmeric|Seed|Powder|pepper|fenugreek|tamarind|coffee|tea/.test(k) ? 'Spices and other' : /^(banana|mango|grapes|pomegranate|papaya|guava)$/.test(k) ? 'Fruit' : 'Vegetables and greens'
/** Everything the planned meals need, added up in raw weights for one person. */
export function shopping(cat: Catalogue, plan: Pick<Plan, 'days'>): ShopLine[] {
  const sum = new Map<string, ShopLine>(), put = (id: string, name: string, grams: number, group: ShopLine['group']) => { const l = sum.get(id); if (l) l.grams += grams; else sum.set(id, { id, name, grams, group }) }
  for (const i of plan.days.flatMap((d) => d.meals).filter((m) => m.state !== 'done').flatMap((m) => m.items)) {
    const d = i.foodId.startsWith('d') ? cat.dishes.get(i.foodId.slice(1)) : undefined
    if (!d) { put(i.foodId, i.name, i.grams, cat.byId.get(i.foodId)?.group === 'fruit' ? 'Fruit' : 'Spices and other'); continue }
    for (const [k, g] of rawOf(d, cat.dishes, i.grams / d.yields)) if (k === 'rice') put('rawRice', INGREDIENTS.rawRice[1], g / 2.8, 'Grains and dals'); else put(k, INGREDIENTS[k][1], g, SECTION(k))
  }
  return [...sum.values()].filter((l) => l.grams >= 1).sort((a, b) => a.group.localeCompare(b.group) || b.grams - a.grams)
}
export const niceWeight = (g: number) => (g >= 1000 ? `${(Math.ceil(g / 50) * 50 / 1000).toFixed(2).replace(/\.?0+$/, '')} kg` : g >= 100 ? `${Math.ceil(g / 10) * 10} g` : `${Math.ceil(g / 5) * 5} g`)
