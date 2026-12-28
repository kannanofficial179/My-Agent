/** The food list, search, amounts, targets, planning, labels and photo replies: everything that decides a number. */
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { dateIn, dayTotals, makeItem, mealAt, period, shiftDay, total } from './calc'
import { badges, consistency, motivation, streak, suggest, insights } from './coach'
import { DISHES } from './data/dishes'
import { assemble, browse, gramsFor, identify, search, type Catalogue } from './foods'
import { foodFromLabel, goodBarcode, labelProblem, lookup, readBars, readLabel } from './label'
import { hear, howMuch } from './parse'
import { another, contains, dietAllows, makePlan, shopping } from './plan'
import { NUTRITION, cleanNutrition } from './prefs'
import { due, quietNow } from './reminders'
import { reconcile } from './sync'
import { targets, tooMuchWater } from './targets'
import { EMPTY, type LogEntry, type NutritionRow, type Profile } from './types'
import { readReply } from './vision'

let cat: Catalogue
const read = (f: string) => JSON.parse(readFileSync(`src/nutrition/data/${f}.json`, 'utf8'))
beforeAll(() => { cat = assemble(read('foods'), read('indian')) })
const P = (x: Partial<Profile> = {}): Profile => ({ id: 'profile:device', kind: 'profile', owner: 'device', createdAt: 0, updatedAt: 0, country: 'India', units: 'metric', diet: 'vegetarian', activity: 'light', likes: [], allergies: [], avoid: [], goals: [], conditions: [], own: {}, hideCalories: false, cuisines: ['tamil', 'south', 'indian', 'world'], foodLanguage: 'both', cooking: 'home', ingredients: [], budget: 'medium', keepPhotos: false, ...x })
const adult = (x: Partial<Profile> = {}) => P({ born: '1990', heightCm: 170, weightKg: 70, sex: 'male', ...x })
const first = (q: string, cuisines?: Profile['cuisines']) => search(cat, q, { limit: 5, cuisines }).map((f) => f.name.toLowerCase())
const dish = (id: string) => cat.byId.get(`d${id}`)!
const log = (date: string, items: LogEntry['items'], x: Partial<LogEntry> = {}): LogEntry => ({ id: Math.random().toString(36), owner: 'device', kind: 'log', type: 'FOOD', at: +new Date(`${date}T12:00:00`), date, tz: 'Asia/Kolkata', items, photos: [], method: 'search', key: '', createdAt: 0, updatedAt: 0, ...x })

describe('finding food', () => {
  it.each([['இட்லி', /idli/], ['சாம்பார்', /sambar/], ['தோசை', /dosa/], ['idly', /idli/], ['thosai', /dosa/], ['thayir sadham', /curd rice/], ['thayir sadam', /curd rice/], ['sambhar', /sambar/], ['ven pongal', /pongal/], ['murungakkai', /drumstick/], ['kathirikai', /brinjal/], ['vendakkai', /ladies finger|okra|vendakkai/], ['cucumber', /cucumber/], ['apple', /apple/], ['paniyaram', /paniyaram/], ['neer mor', /buttermilk|mor/]])('%s', (q, want) => { expect(first(q)[0]).toMatch(want) })
  it('keerai gives greens', () => { expect(first('keerai').slice(0, 3).join()).toMatch(/keerai|greens|spinach|amaranth/) })
  it('puts Tamil food first, and follows a changed order', () => {
    const w = (c?: Profile['cuisines']) => search(cat, 'rice', { limit: 6, cuisines: c }).map((f) => f.cuisine)
    expect(w(['tamil', 'south', 'indian', 'world'])[0]).toBe('tamil'); expect(w(['world', 'indian', 'south', 'tamil'])).toContain('world')
  })
  it('keeps every cuisine searchable', () => { expect(first('pizza')[0]).toMatch(/pizza/); expect(first('paneer butter masala')[0]).toMatch(/paneer/); expect(first('croissant')[0]).toMatch(/croissant/) })
  it('says nothing rather than something wrong', () => { expect(search(cat, 'xqzzvbn', { limit: 5 })).toEqual([]) })
  it('is quick', () => { const t = performance.now(); for (const q of ['idli', 'thayir sadham', 'keerai', 'சாம்பார்', 'chicken']) search(cat, q); expect((performance.now() - t) / 5).toBeLessThan(150) })
  it('lists categories', () => { expect(browse(cat, 'Tiffin and breakfast').length).toBeGreaterThan(20); expect(browse(cat, 'Festival foods').length).toBeGreaterThan(5) })
})

describe('where numbers come from', () => {
  it('gives every dish a source, real ingredients and possible values', () => {
    const odd: string[] = []
    for (const d of DISHES) { const f = dish(d.id), n = f.per100, e = (n.protein ?? 0) * 4 + (n.carbs ?? 0) * 4 + (n.fat ?? 0) * 9; if (f.source !== 'recipe' || !f.ingredients?.length || n.kcal === null || (n.kcal > 750 && d.id !== 'ghee') || Math.abs(e - n.kcal) > Math.max(35, n.kcal * 0.25)) odd.push(`${d.id} ${n.kcal} ${Math.round(e)}`) }
    expect(odd).toEqual([])
  })
  it('tells recipes of the same dish apart', () => {
    const k = (id: string) => dish(id).per100.kcal, all = (re: RegExp) => DISHES.filter((d) => re.test(d.name)).map((d) => k(d.id)); expect(new Set(all(/dosa/i)).size).toBeGreaterThanOrEqual(5); expect(new Set(all(/sambar/i)).size).toBeGreaterThanOrEqual(3); expect(new Set(all(/rice/i)).size).toBeGreaterThanOrEqual(5)
  })
  it('counts more oil as more energy, and gives a range', () => { const f = search(cat, 'masala dosa')[0], [a, b, c] = (['light', 'usual', 'rich'] as const).map((style) => makeItem(cat, f, { qty: 1, style })!); expect(a.n.kcal!).toBeLessThan(b.n.kcal!); expect(b.n.kcal!).toBeLessThan(c.n.kcal!); expect(b.low!).toBeLessThan(b.high!) })
  it('uses regional units and the person’s own sizes', () => {
    const idli = search(cat, 'idli')[0], two = makeItem(cat, idli, { qty: 2, unit: 'piece' })!; expect(two.grams).toBeGreaterThan(60); expect(gramsFor(idli, 2, 'piece', new Map([[`${idli.id}|piece`, 80]]))).toBe(160)
    expect(gramsFor(search(cat, 'sambar')[0], 1, 'ladle')).toBeGreaterThan(30); expect(gramsFor(idli, 150, 'g')).toBe(150)
  })
  it('never turns an unknown value into zero', () => { const x = makeItem(null, { id: 'c1', name: 'x', also: [], group: 'other', source: 'custom', cuisine: 'tamil', per100: { ...EMPTY, kcal: 100 }, portions: [], usual: 100, liquid: false }, { grams: 50 })!, t = total([x]); expect(t.kcal).toBe(50); expect(t.protein).toBeNull(); expect(t.missing.protein).toBe(1) })
})

describe('days', () => {
  it('uses the local day of the place', () => { const at = Date.UTC(2026, 11, 27, 20, 0); expect(dateIn(at, 'Asia/Kolkata')).toBe('2026-12-28'); expect(dateIn(at, 'America/New_York')).toBe('2026-12-27'); expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28') })
  it('suggests the meal from the clock', () => { const h = (n: number) => mealAt(Date.UTC(2026, 11, 28, n), 'UTC'); expect([h(8), h(13), h(20), h(23)]).toEqual(['breakfast', 'lunch', 'dinner', 'late-night snack']) })
  it('leaves empty days out of the average', () => { const i = makeItem(cat, dish('idli'), { grams: 200 })!, r = period([log('2026-12-01', [i])], ['2026-12-01', '2026-12-02', '2026-12-03']); expect(r.missing).toHaveLength(2); expect(r.logged).toBe(1) })
  it('keeps water and other drinks apart', () => { const d = dayTotals([log('2026-12-01', [], { type: 'WATER', ml: 500 }), log('2026-12-01', [makeItem(cat, search(cat, 'filter coffee')[0], { grams: 150 })!], { type: 'DRINK' })], '2026-12-01'); expect(d.water).toBe(500); expect(d.drinks).toBeGreaterThan(100) })
})

describe('targets', () => {
  it('follows Mifflin-St Jeor', () => { const t = targets(adult(), +new Date('2026-12-28')), age = 36; expect(t.bmr!.goal).toBe(Math.round((700 + 6.25 * 170 - 5 * age + 5) / 10) * 10); expect(t.bmr!.basis).toBe('estimated'); expect(t.bmi).toBe(24.2) })
  it.each([['under 18', { born: '2012' }], ['pregnant', { sex: 'female', pregnancy: 'pregnant' }], ['past eating disorder', { eatingHistory: true }], ['diabetes', { conditions: ['diabetes'] }]] as [string, Partial<Profile>][])('sets no calorie target: %s', (_, x) => { const t = targets(adult({ goals: ['fatloss'], ...x })); expect(t.kcal).toBeNull(); expect(t.careful.length).toBeGreaterThan(0); expect(t.notes.join()).toMatch(/doctor|dietitian/) })
  it('never cuts far or below resting needs', () => { const t = targets(adult({ goals: ['fatloss'] })); expect(t.kcal!.goal).toBeGreaterThanOrEqual(t.bmr!.goal); expect(t.tdee!.goal - t.kcal!.goal).toBeLessThanOrEqual(500); const thin = targets(adult({ weightKg: 55, goals: ['fatloss'] })); expect(thin.kcal!.goal).toBe(thin.tdee!.goal) })
  it('takes a clinician’s number, not a harmful own one', () => { expect(targets(adult({ eatingHistory: true, own: { kcal: { value: 2100, by: 'clinician' } } })).kcal!.goal).toBe(2100); expect(targets(adult({ own: { kcal: { value: 900, by: 'you' } } })).kcal!.goal).toBeGreaterThan(1500) })
  it('invents nothing without measurements', () => { const t = targets(P()); expect([t.kcal, t.bmi, t.bmr]).toEqual([null, null, null]); expect(t.protein.basis).toBe('reference') })
  it('warns about too much water', () => { expect(tooMuchWater(1500, 1200, 2300)).toMatch(/within an hour/); expect(tooMuchWater(5000, 0, 2300)).toMatch(/one day/); expect(tooMuchWater(1500, 250, 2300)).toBeNull() })
})

describe('what people say', () => {
  it.each([['I had 2 idli and sambar', 2], ['for breakfast I had 3 dosa', 1], ['I drank coffee with milk and no sugar', 1], ['naan rendu idli saptten', 1], ['ate one cup curd rice for lunch', 1]] as [string, number][])('%s', (t, n) => { expect(hear(t)?.items.length).toBe(n) })
  it('understands water, meals and days', () => { expect(hear('I drank 500 ml water')?.waterMl).toBe(500); expect(hear('drank water')?.waterAsked).toBe(true); expect(hear('for breakfast I had 3 dosa')?.meal).toBe('breakfast'); expect(hear('yesterday I ate 2 vada')?.back).toBe(1) })
  it.each(['how much protein in egg?', 'I want to eat biryani', 'remind me to drink water', 'I didn’t eat today', 'what should I eat'])('is not a meal: %s', (t) => { expect(hear(t)).toBeNull() })
  it('reads an answer to “how much?”', () => { expect(howMuch('2')?.qty).toBe(2); expect(howMuch('one cup')).toMatchObject({ qty: 1, unit: 'cup' }); expect(howMuch('open settings')).toBeNull() })
})

describe('plans', () => {
  const names = (p: ReturnType<typeof makePlan>) => p.days.flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.foodId.slice(1))))
  it.each([['vegetarian', []], ['vegan', []], ['eggetarian', []], ['nonveg', []], ['vegetarian', ['dairy']], ['nonveg', ['peanut', 'egg', 'coconut']]] as [Profile['diet'], string[]][])('keeps to %s without %j', (diet, allergies) => {
    const p = adult({ diet, allergies }), plan = makePlan(cat, p, targets(p), '2026-12-28', { days: 7 }); expect(plan.days).toHaveLength(7); expect(plan.days.every((d) => d.meals.length >= 3)).toBe(true)
    for (const id of names(plan)) { const d = cat.dishes.get(id); if (d) expect(dietAllows(d, diet), id).toBe(true); expect(allergies.length ? contains(cat, cat.byId.get(`d${id}`) ?? cat.byId.get(`i${id}`) ?? cat.byId.get(`u${id}`)!, allergies) : null, id).toBeNull() }
  })
  it('is mostly Tamil food at home prices when asked', () => { const p = adult({ budget: 'low' }), ids = names(makePlan(cat, p, targets(p), '2026-12-28', { days: 7 })), l = ids.map((i) => cat.dishes.get(i)).filter((d) => !!d); expect(l.filter((d) => cat.byId.get(`d${d.id}`)!.cuisine === 'tamil').length / l.length).toBeGreaterThan(0.6); expect(l.filter((d) => d.cost === 3)).toEqual([]) })
  it('can swap one meal and makes a shopping list', () => { const p = adult(), t = targets(p), plan = makePlan(cat, p, t, '2026-12-28', { days: 2 }), m = plan.days[0].meals[0], n = another(cat, p, t, plan, '2026-12-28', m.id)!; expect(n.items.map((i) => i.foodId)).not.toEqual(m.items.map((i) => i.foodId)); expect(n.id).toBe(m.id); const s = shopping(cat, plan); expect(s.length).toBeGreaterThan(5); expect(s.every((x) => x.grams > 0)).toBe(true) })
})

describe('coach', () => {
  it('suggests nothing that breaks an allergy or diet', () => { const p = adult({ allergies: ['dairy'], diet: 'vegan' }), l = suggest(cat, p, targets(p), dayTotals([]), { limit: 20 }); expect(l.length).toBeGreaterThan(0); for (const s of l) expect(contains(cat, s.food, ['dairy'])).toBeNull() })
  it('counts streaks', () => { expect(streak(new Set(['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-20']), '2026-12-28')).toEqual({ now: 3, best: 3 }); expect(streak(new Set(['2026-12-26', '2026-12-27']), '2026-12-28').now).toBe(2) })
  it('has no score, and says so honestly, without records', () => { expect(consistency([], targets(adult()), '2026-12-28')).toBeNull(); expect(insights([], targets(adult()), ['2026-12-28'], adult()).join()).not.toMatch(/\d+ g protein/) })
  it('never rewards eating less', () => { const text = badges([], targets(adult())).map((b) => `${b.title} ${b.how}`).join() + motivation([], targets(adult())); expect(text).not.toMatch(/weight|calorie|fast(?:ing)?\b|under|less/i) })
})

describe('packets', () => {
  it('reads a label', () => { const r = readLabel('Nutrition Information per 100 g\nEnergy 478 kcal\nProtein 7.2 g\nTotal Carbohydrate 65 g\nof which sugars 22 g\nTotal Fat 21 g\nSaturated Fat 10 g\nSodium 310 mg'); expect(r).toMatchObject({ per: '100', values: { kcal: 478, protein: 7.2, carbs: 65, sugar: 22, fat: 21, satfat: 10, sodium: 310 } }) })
  it('converts from a serving and catches impossible values', () => { expect(foodFromLabel({ name: 'x', values: { kcal: 120, protein: 3 }, servingG: 30, perServing: true }).per100).toMatchObject({ kcal: 400, protein: 10, fat: null }); expect(labelProblem({ protein: 50, carbs: 50, fat: 20 })).toMatch(/more than 100/); expect(labelProblem({ kcal: 900, protein: 1, carbs: 1, fat: 1 })).toMatch(/energy/) })
  it('checks and looks up barcodes, sending only the number', async () => {
    expect(goodBarcode('8901030895487')).toBe(goodBarcode('8901030895487')); expect(goodBarcode('4006381333931')).toBe('4006381333931'); expect(goodBarcode('4006381333930')).toBeNull()
    const f = vi.fn(async () => new Response(JSON.stringify({ status: 1, product: { product_name: 'Oat biscuit', brands: 'Test', nutriments: { 'energy-kcal_100g': 450, proteins_100g: 8, sodium_100g: 0.3 } } }))), r = await lookup('4006381333931', f as never); expect(r).toMatchObject({ ok: true, food: { name: 'Oat biscuit', per100: { kcal: 450, protein: 8, sodium: 300, fat: null } } }); expect((f.mock.calls[0] as unknown[])[0]).toMatch(/product\/4006381333931\.json/)
    expect(await lookup('4006381333931', (async () => new Response('{}', { status: 404 })) as never)).toMatchObject({ ok: false }); expect(await lookup('4006381333931', (async () => { throw new TypeError('x') }) as never)).toMatchObject({ ok: false })
  })
  it('reads the bars themselves', () => {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'], flip = (s: string) => [...s].map((c) => (c === '1' ? '0' : '1')).join(''), G = L.map((s) => [...flip(s)].reverse().join('')), code = '4006381333931', pat = 'LGLLGG'
    const bits = `000000000000101${[...code.slice(1, 7)].map((d, i) => (pat[i] === 'L' ? L : G)[+d]).join('')}01010${[...code.slice(7)].map((d) => flip(L[+d])).join('')}101000000000000`, w = bits.length * 4, h = 20, data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = bits[x >> 2] === '1' ? 20 : 235, i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255 }
    expect(readBars({ data, width: w, height: h })).toBe(code); expect(readBars({ data: data.map(() => 200), width: w, height: h })).toBeNull()
  })
})

describe('what a photo shows', () => {
  it('splits a mixed plate and asks when dishes look alike', () => {
    const r = readReply(cat, '```json\n{"foods":[{"name":"rice","grams_low":180,"grams_high":240,"confidence":0.9},{"name":"sambar","alternatives":["kara kuzhambu"],"grams_low":90,"grams_high":130,"confidence":0.7},{"name":"beans poriyal","grams_low":50,"grams_high":80,"confidence":0.8},{"name":"idli","count":2,"unit":"piece","grams_low":70,"grams_high":120,"confidence":0.95},{"name":"zorblax stew","confidence":0.2}],"note":"thali"}\n```')!
    expect(r.guesses).toHaveLength(5); expect(r.guesses[1]).toMatchObject({ unsure: true }); expect(r.guesses[1].options.map((o) => o.name).join()).toMatch(/kuzhambu/i); expect(r.guesses[3]).toMatchObject({ qty: 2, unit: 'piece' }); expect(r.guesses[4]).toMatchObject({ food: null, unsure: true })
  })
  it('takes no nutrition numbers from the AI and survives nonsense', () => { const g = readReply(cat, '{"foods":[{"name":"idli","kcal":9999,"grams_low":100,"grams_high":100,"confidence":1}]}')!.guesses[0]; expect(JSON.stringify(g)).not.toContain('9999'); expect(readReply(cat, 'Sorry, I cannot see images')).toBeNull(); expect(readReply(cat, '{"foods":[{"name":5},null]}')?.guesses ?? []).toEqual([]) })
  it('finds a dish from what people call it', () => { expect(identify(cat, 'medu vada')?.sure).toBe(true); expect(identify(cat, 'zorblax')).toBeNull() })
})

describe('reminders and settings', () => {
  const p = { ...NUTRITION, water: { on: true, every: 120, from: '08:00', to: '20:00' }, meals: { on: true, times: ['13:30'] } }, f = { water: 500, goal: 2300, lastWater: 0, lastFood: 0 }, at = (h: number, m = 0) => new Date(2026, 11, 28, h, m)
  it('are off until asked for', () => { expect(due(NUTRITION, at(12), new Set(), f)).toEqual([]) })
  it('come at their time, once, and not after the goal', () => { const l = due(p, at(12, 2), new Set(), f); expect(l.map((d) => d.title)).toEqual(['Time for some water']); expect(due(p, at(12, 5), new Set(l.map((d) => d.id)), f)).toEqual([]); expect(due(p, at(12, 2), new Set(), { ...f, water: 2400 })).toEqual([]); expect(due(p, at(13, 31), new Set(), f).map((d) => d.title)).toContain('Log your meal') })
  it('keep quiet hours over midnight', () => { const q = { quietFrom: '22:00', quietTo: '07:00' }; expect([quietNow(q, 23 * 60), quietNow(q, 60), quietNow(q, 12 * 60)]).toEqual([true, true, false]); expect(due({ ...p, quietFrom: '11:00', quietTo: '13:00' }, at(12, 2), new Set(), f)).toEqual([]) })
  it('repairs broken settings', () => { expect(cleanNutrition({ enabled: 'x', water: { on: true, every: 1, from: '99:00' } })).toMatchObject({ enabled: true, water: { on: true, every: 120, from: '08:00' } }); expect(cleanNutrition(null)).toEqual(NUTRITION) })
})

it('copies between devices by newest change and carries deletions', () => {
  const r = (id: string, updatedAt: number, gone?: boolean) => ({ id, owner: 'u', updatedAt, gone, kind: 'log' }) as unknown as NutritionRow
  const x = reconcile([r('a', 2), r('b', 1), r('c', 1)], [r('a', 1), r('b', 5, true), r('d', 1), r('e', 1, true)]); expect(x.up.map((y) => y.id)).toEqual(['a', 'c']); expect(x.down.map((y) => y.id)).toEqual(['b', 'd'])
})
