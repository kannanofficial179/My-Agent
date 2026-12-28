/** Packaged food: the label's own text, a public product list by barcode, and a barcode reader that works in every browser. */
import { EMPTY, NUTRIENTS, type Food, type Nutrient, type Nutrients } from './types'

/** Reads values per 100 g (or 100 ml) from the text of a label. Only what is printed is returned; the person checks it before it is used. */
const LINE: [RegExp, Nutrient][] = [[/energy|calories|kcal/i, 'kcal'], [/saturated|\bsfa\b/i, 'satfat'], [/total fat|^\W*fat\b/i, 'fat'], [/protein/i, 'protein'], [/dietary fib(?:re|er)|\bfib(?:re|er)\b/i, 'fibre'], [/total sugars?|^\W*(?:of which )?sugars?\b/i, 'sugar'], [/carbohydrate|\bcarbs?\b/i, 'carbs'], [/sodium/i, 'sodium'], [/calcium/i, 'calcium'], [/\biron\b/i, 'iron'], [/potassium/i, 'potassium'], [/vitamin c/i, 'vitC']]
export interface LabelRead { values: Partial<Nutrients>; per: '100' | 'serving' | 'unknown'; servingG?: number; found: number }
export function readLabel(text: string): LabelRead {
  const values: Partial<Nutrients> = {}, lines = text.replace(/(\d)[oO](?=\d|\b)/g, '$10').split(/\n/)
  const serving = /serv(?:ing|e)(?: size)?[^\d\n]{0,14}(\d+(?:\.\d+)?)\s*(?:g|ml)\b/i.exec(text), hundred = /100\s*(?:g|ml|gm)\b/i.test(text)
  for (const l of lines) {
    const k = LINE.find(([re]) => re.test(l)); if (!k || values[k[1]] !== undefined || /added sugar|trans/i.test(l)) continue
    // The first number after the name; percentages of a daily amount are not values.
    const m = /[a-z)\]:.\s](?:<\s*)?(\d{1,5}(?:[.,]\d+)?)\s*(kcal|cal|kj|mg|mcg|µg|g)?(?!\s*%)/i.exec(l.replace(/per 100 ?(?:g|ml)|vitamin c/gi, ' ').replace(/\((kcal|kj|g|mg)\)/gi, ' $1 ').replace(/^([^\d]*?)\b(kcal|kj|mg|g)\b\s+(\d+(?:[.,]\d+)?)/i, '$1 $3 $2')); if (!m) continue
    let v = +m[1].replace(',', '.'); const u = (m[2] ?? '').toLowerCase()
    if (k[1] === 'kcal' && u === 'kj') { const kc = /(\d+(?:\.\d+)?)\s*kcal/i.exec(l); v = kc ? +kc[1] : Math.round(v / 4.184) }
    if (['sodium', 'calcium', 'iron', 'potassium', 'vitC'].includes(k[1]) && u === 'g') v *= 1000
    if (!['kcal', 'sodium', 'calcium', 'iron', 'potassium', 'vitC'].includes(k[1]) && v > 100) continue
    if (k[1] === 'kcal' && v > 900) continue
    values[k[1]] = v
  }
  return { values, per: hundred ? '100' : serving ? 'serving' : 'unknown', ...(serving ? { servingG: +serving[1] } : {}), found: Object.keys(values).length }
}
export function foodFromLabel(o: { name: string; brand?: string; values: Partial<Nutrients>; servingG?: number; perServing?: boolean; liquid?: boolean; barcode?: string }): Omit<Food, 'id'> {
  const k = o.perServing && o.servingG ? 100 / o.servingG : 1, per100 = { ...EMPTY, ...Object.fromEntries(Object.entries(o.values).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)).map(([n, v]) => [n, Math.round((v as number) * k * 100) / 100])) } as Nutrients
  return { name: o.name, also: o.brand ? [o.brand] : [], group: o.liquid ? 'drink' : 'other', source: 'label', cuisine: 'indian', per100, portions: o.servingG ? [{ unit: 'serving', grams: o.servingG }] : [], usual: o.servingG ?? 100, liquid: !!o.liquid, ...(o.brand ? { brand: o.brand } : {}), ...(o.barcode ? { barcode: o.barcode } : {}) }
}
/** Label values that can't all be true. */
export function labelProblem(v: Partial<Nutrients>): string | null {
  const sum = (v.protein ?? 0) + (v.carbs ?? 0) + (v.fat ?? 0); if (sum > 105) return 'Protein, carbohydrate and fat add up to more than 100 g in 100 g. Please check them.'
  if (NUTRIENTS.some((k) => (v[k] ?? 0) < 0)) return 'Values can’t be below zero.'
  if (v.kcal && v.protein != null && v.carbs != null && v.fat != null) { const e = v.protein * 4 + v.carbs * 4 + v.fat * 9; if (Math.abs(e - v.kcal) > Math.max(60, v.kcal * 0.35)) return `The energy doesn’t fit the other values: they come to about ${Math.round(e)} kcal. Please check the label.` }
  return null
}

export const goodBarcode = (s: string) => { const d = s.replace(/\D/g, ''); if (![8, 12, 13, 14].includes(d.length)) return null; const n = [...d].map(Number), c = n.pop()!; return (10 - n.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0) % 10) % 10 === c ? d : null }
export type Lookup = { ok: true; food: Omit<Food, 'id'>; missing: Nutrient[] } | { ok: false; message: string }
/** Only the number on the packet is sent. */
export async function lookup(code: string, f: typeof fetch = fetch): Promise<Lookup> {
  const d = goodBarcode(code); if (!d) return { ok: false, message: 'That isn’t a complete barcode number. Check the digits under the bars.' }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, message: 'You’re offline, so the product can’t be looked up. Enter the values from the packet instead.' }
  let j: { status?: number; product?: { product_name?: string; product_name_en?: string; brands?: string; serving_quantity?: number | string; quantity?: string; nutriments?: Record<string, number | string> } }
  try { const r = await f(`https://world.openfoodfacts.org/api/v2/product/${d}.json?fields=product_name,product_name_en,brands,serving_quantity,quantity,nutriments`, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15_000) }); if (r.status === 404) return { ok: false, message: 'This product isn’t in the public list yet. Enter the values from the packet instead.' }; if (!r.ok) throw new Error(String(r.status)); j = await r.json() as typeof j } catch { return { ok: false, message: 'The product list couldn’t be reached. Try again, or enter the values from the packet.' } }
  const p = j.product, name = (p?.product_name_en || p?.product_name || '').trim(); if (!p || !name) return { ok: false, message: 'This product isn’t in the public list yet. Enter the values from the packet instead.' }
  const g = (k: string, by = 1) => { const v = Number(p.nutriments?.[`${k}_100g`]); return p.nutriments?.[`${k}_100g`] === undefined || p.nutriments[`${k}_100g`] === '' || !Number.isFinite(v) ? null : Math.round(v * by * 100) / 100 }
  const per100: Nutrients = { kcal: g('energy-kcal') ?? (g('energy') === null ? null : Math.round(g('energy')! / 4.184)), protein: g('proteins'), carbs: g('carbohydrates'), fat: g('fat'), fibre: g('fiber'), sugar: g('sugars'), sodium: g('sodium', 1000), satfat: g('saturated-fat'), calcium: g('calcium', 1000), iron: g('iron', 1000), potassium: g('potassium', 1000), vitA: g('vitamin-a', 1e6), vitC: g('vitamin-c', 1000), b12: g('vitamin-b12', 1e6), folate: null }
  if (per100.kcal === null && per100.protein === null) return { ok: false, message: `“${name}” is in the public list, but without nutrition values. Enter them from the packet instead.` }
  const serve = Number(p.serving_quantity) || undefined, liquid = /\d\s*(ml|l|cl)\b/i.test(p.quantity ?? '')
  return { ok: true, food: { name: name.slice(0, 100), also: p.brands ? [p.brands.slice(0, 60)] : [], group: liquid ? 'drink' : 'other', source: 'barcode', cuisine: 'world', per100, portions: serve ? [{ unit: 'serving', grams: serve }] : [], usual: serve ?? 100, liquid, barcode: d, ...(p.brands ? { brand: p.brands.slice(0, 60) } : {}) }, missing: (['kcal', 'protein', 'carbs', 'fat', 'fibre', 'sodium'] as Nutrient[]).filter((k) => per100[k] === null) }
}

// ------------------------------------------------------------ reading the bars (EAN-13, UPC-A, EAN-8)
const L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'], FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
function digit(w: number[]): { n: number; set: 'L' | 'G'; err: number } | null {
  const sum = w[0] + w[1] + w[2] + w[3]; let best: { n: number; set: 'L' | 'G'; err: number } | null = null
  for (let n = 0; n < 10; n++) for (const set of ['L', 'G'] as const) { let err = 0; for (let i = 0; i < 4; i++) err += Math.abs(w[i] * 7 / sum - +L[n][set === 'L' ? i : 3 - i]); if (!best || err < best.err) best = { n, set, err } }
  return best && best.err < 1.6 ? best : null
}
/** One row of brightness values; null when no valid code crosses it. */
export function readRow(row: ArrayLike<number>): string | null {
  let lo = 255, hi = 0; for (let i = 0; i < row.length; i++) { if (row[i] < lo) lo = row[i]; if (row[i] > hi) hi = row[i] } if (hi - lo < 40) return null
  const mid = (lo + hi) / 2, runs: number[] = []; let dark = false, n = 0
  for (let i = 0; i < row.length; i++) { const d = row[i] < mid; if (d === dark) n++; else { runs.push(n); n = 1; dark = d } } runs.push(n)      // even = light, odd = dark
  for (const r of [runs, runs.length % 2 ? [...runs].reverse() : [...runs, 0].reverse()]) for (let s = 1; s + 58 < r.length + 1; s += 2) for (const half of [6, 4]) {
    const unit = (r[s] + r[s + 1] + r[s + 2]) / 3; if (r[s - 1] < unit * 5 || [0, 1, 2].some((i) => Math.abs(r[s + i] - unit) > unit * 0.6)) continue
    const left: ReturnType<typeof digit>[] = [], right: ReturnType<typeof digit>[] = []; for (let i = 0; i < half; i++) { left.push(digit(r.slice(s + 3 + i * 4, s + 7 + i * 4))); right.push(digit(r.slice(s + 8 + half * 4 + i * 4, s + 12 + half * 4 + i * 4))) }
    if ([...left, ...right].some((d) => !d) || right.some((d) => d!.set !== 'L')) continue
    const first = half === 6 ? FIRST.indexOf(left.map((d) => d!.set).join('')) : -1; if (half === 6 && first < 0) continue
    const code = `${half === 6 ? first : ''}${[...left, ...right].map((d) => d!.n).join('')}`; if (goodBarcode(code)) return code.length === 13 && code[0] === '0' ? code.slice(1) : code
  }
  return null
}
export function readBars(img: { data: Uint8ClampedArray; width: number; height: number }): string | null {
  for (const at of [0.5, 0.42, 0.58, 0.34, 0.66, 0.25, 0.75]) {
    const y = Math.floor(img.height * at), row = new Float32Array(img.width)
    for (let x = 0; x < img.width; x++) for (let dy = -1; dy <= 1; dy++) { const i = (Math.min(img.height - 1, Math.max(0, y + dy)) * img.width + x) * 4; row[x] += (img.data[i] * 0.3 + img.data[i + 1] * 0.59 + img.data[i + 2] * 0.11) / 3 }
    const c = readRow(row); if (c) return c
  }
  return null
}
