/**
 * Makes src/nutrition/data/foods.json from USDA FoodData Central (public domain, CC0). Run by hand when USDA publishes new data:
 *   node scripts/build-foods.mjs <folder with surveyDownload.json> <folder with FoodData_Central_sr_legacy_food_json_*.json>
 * Downloads: https://fdc.nal.usda.gov/download-datasets (FNDDS "Survey" JSON and SR Legacy JSON).
 * Values are copied, per 100 g, never adjusted. A value USDA does not give stays null; it is not filled in.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
const [surveyDir, srDir] = process.argv.slice(2)
if (!surveyDir || !srDir) throw new Error('Give the two folders.')
const load = (d) => Object.values(JSON.parse(readFileSync(path.join(d, readdirSync(d).find((f) => f.endsWith('.json'))), 'utf8')))[0]
/** kcal, protein, carbs, fat, fibre, sugar, sodium, satfat, calcium, iron, potassium, vitA (RAE), vitC, b12, folate (DFE) */
const NUTRIENTS = [1008, 1003, 1005, 1004, 1079, 2000, 1093, 1258, 1087, 1089, 1092, 1106, 1162, 1178, 1190]
const sig = (v) => (v == null ? null : +Number(v).toPrecision(3))
const values = (f) => { const m = new Map(f.foodNutrients.map((n) => [n.nutrient.id, n.amount])); return NUTRIENTS.map((id) => sig(m.get(id))) }

/** Survey entries that are poor stand-ins for the real dish; src/nutrition/data/dishes.ts has these from their ingredients. */
const REPLACED = new Set(['Idli', 'Dosa, plain', 'Dosa, with filling', 'Vada', 'Dal', 'Upma', 'Sambar, vegetable stew', 'Cheese, paneer', 'Palak Paneer', 'Chutney', 'Bread, chappatti or roti', 'Bread, puri', 'Biryani with vegetables', 'Biryani with chicken', 'Pakora', 'Tea, hot, with milk', 'Chicken curry', 'Fish curry', 'Vegetable curry', 'Lentil curry', 'Water, tap', 'Water, NFS', 'Water, bottled, plain', 'Water, baby'])
const GROUPS = [
  [/^baby|formula|human milk|baby water/i, null], [/tap water|bottled water/i, null],
  [/liquor|beer|wine/i, 'alcohol'], [/coffee/i, 'coffee'], [/^tea$/i, 'tea'], [/juice/i, 'juice'], [/milk shakes|^milk,|flavored milk|plant-based milk/i, 'milk'],
  [/soft drink|fruit drinks|sport and energy|diet drinks|smoothies|nutritional beverages|enhanced water|carbonated water/i, 'drink'],
  [/nuts and seeds/i, 'nut'], [/egg/i, 'egg'], [/yogurt|cheese$|^cheese|cream/i, 'dairy'], [/apple|banana|grape|peach|berr|citrus fruits|melon|dried fruit|pear|pineapple|mango|other fruits/i, 'fruit'],
  [/fish|shellfish|seafood/i, 'fish'], [/chicken|poultry|turkey/i, 'chicken'], [/beef|pork|lamb|meat|sausage|frank|bacon|liver|burger/i, 'meat'],
  [/bean|pea|legume|soy and/i, 'legume'], [/rice/i, 'rice'], [/bread|roll|bagel|tortilla|biscuit|pancake/i, 'bread'], [/pasta|noodle|ramen|mein|macaroni/i, 'noodles'], [/cereal|oat|grits/i, 'grain'],
  [/cake|cookie|candy|doughnut|dessert|pudding|gelatin|jam|sugar|ice cream/i, 'sweet'], [/chip|popcorn|pretzel|cracker|bar|fries/i, 'snack'], [/soup/i, 'soup'], [/pizza|burrito|nacho|taco|sandwich|turnover|mexican/i, 'fastfood'],
  [/dressing|butter|margarine|mayonnaise|condiment|dips|sauce/i, 'fat'], [/vegetable|potato|carrot|tomato|onion|cabbage|lettuce|corn|broccoli|spinach|string|olives/i, 'veg'], [/protein/i, 'supplement'],
]
const group = (c) => { for (const [re, g] of GROUPS) if (re.test(c)) return g; return 'other' }
const clean = (s) => s.replace(/\s*\(Includes foods for USDA's Food Distribution Program\)/, '').replace(/, year round average/, '').trim()

const out = []
for (const f of load(surveyDir)) {
  const name = f.description; if (REPLACED.has(name) || /NS as to|as ingredient|for use on a sandwich|used in cooking|^Baby|^Infant|Guideline/i.test(name)) continue
  const cat = f.foodAttributes.find((a) => a.name === 'WWEIA Category description')?.value ?? ''; const g = group(cat); if (!g) continue
  const also = f.foodAttributes.filter((a) => a.foodAttributeType?.id === 1001).map((a) => a.value).join('; ').slice(0, 120)
  let usual = 0; const portions = []
  for (const p of [...f.foodPortions].sort((a, b) => a.sequenceNumber - b.sequenceNumber)) {
    if (/not specified/i.test(p.portionDescription)) { usual = p.gramWeight; continue }
    if (/guideline|surface inch|linear inch|cubic inch|100 calorie|school container/i.test(p.portionDescription)) continue
    portions.push(`${p.portionDescription.replace(/^1 /, '')}=${p.gramWeight}`)
  }
  out.push([f.fdcId, clean(name), also, g, values(f), portions.slice(0, 7).join('|'), usual])
}
// Raw ingredients and a few plain foods, for recipes and for logging on their own
const SR = {
  legume: [174259, 174256, 172436, 172437, 173756, 173758, 174284, 172420, 173744, 174288, 169957, 172430, 172476, 172475], grain: [169756, 169758, 169714, 168933, 168893, 169761, 168927, 169705, 169702, 168874, 169698],
  rice: [169757, 169759], bread: [172688], nut: [170169, 170172, 170162, 170567, 170150, 174266], fat: [171016, 171025, 171412, 172337, 171314, 173430, 170859], dairy: [171284, 172225, 172224], milk: [172217],
  veg: [170000, 170457, 170026, 170393, 169961, 169975, 169986, 169228, 169260, 170483, 170419, 168462, 168385, 169997, 169230, 169231, 170497, 168215, 168448, 169232, 168393, 170069, 168482, 168409, 169225, 169145, 169276, 169247, 168416],
  fruit: [167763, 167747, 171726, 173944, 169910], sweet: [169655, 168833, 169640], other: [173468], spice: [170929, 170923, 172231, 170922, 170932, 170931, 171324, 171323], chicken: [171052, 171477], meat: [175303], fish: [175122, 175179], egg: [171287], coffee: [171890], tea: [173227],
}
const sr = new Map(load(srDir).map((f) => [f.fdcId, f]))
for (const [g, ids] of Object.entries(SR)) for (const id of ids) {
  const f = sr.get(id); if (!f) throw new Error(`No SR food ${id}`)
  const portions = f.foodPortions.filter((p) => p.amount && p.modifier).map((p) => `${p.modifier}=${sig(p.gramWeight / p.amount)}`)
  out.push([id, clean(f.description), '', g, values(f), portions.slice(0, 6).join('|'), 0, 1])
}
writeFileSync(new URL('../src/nutrition/data/foods.json', import.meta.url), `[\n${out.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`)
console.log(out.length, 'foods')
