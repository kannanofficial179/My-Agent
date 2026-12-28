/** Reads what someone ate or drank out of an ordinary sentence, in English, Tamil, or Tamil in English letters. It never fills in an amount that was not said. */
import { unitOf } from './foods'
import type { Meal } from './types'
import { plain } from './words'

export interface Said { phrase: string; qty?: number; unit?: string }
export interface Heard { items: Said[]; waterMl?: number; /** Water was named without an amount. */ waterAsked?: boolean; meal?: Meal; /** Days back: 1 = yesterday. */ back?: number; hour?: number; /** An eating or drinking word, so this is clearly about food. */ certain: boolean; drank: boolean }

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, half: 0.5, quarter: 0.25, couple: 2, dozen: 12,
  oru: 1, onnu: 1, ondru: 1, rendu: 2, renda: 2, irandu: 2, moonu: 3, munu: 3, moondru: 3, naalu: 4, nalu: 4, naangu: 4, anju: 5, ainthu: 5, aaru: 6, ezhu: 7, ettu: 8, pathu: 10, arai: 0.5, ara: 0.5,
  ஒரு: 1, ஒன்று: 1, ஒண்ணு: 1, இரண்டு: 2, ரெண்டு: 2, மூன்று: 3, மூணு: 3, நான்கு: 4, நாலு: 4, ஐந்து: 5, அஞ்சு: 5, ஆறு: 6, ஏழு: 7, எட்டு: 8, பத்து: 10, அரை: 0.5 }
const UNIT = 'ml|mls|millilit(?:er|re)s?|l|lit(?:er|re)s?|ltr|g|gm|gms|grams?|kg|kilos?|cups?|glass(?:es)?|tumblers?|mugs?|bottles?|bowls?|small bowls?|katoris?|kinnam|ladles?|karandi|scoops?|tablespoons?|tbsp|teaspoons?|tsp|spoons?|handfuls?|plates?|half plates?|slices?|pieces?|pcs|servings?|portions?|கப்|கிளாஸ்|டம்ளர்|கிண்ணம்|கரண்டி|ஸ்பூன்|கைப்பிடி|தட்டு|துண்டு|மில்லி|லிட்டர்|கிராம்'
const SIZE: Record<string, string> = { small: 'small', little: 'small', chinna: 'small', சின்ன: 'small', medium: 'medium', large: 'large', big: 'large', periya: 'large', பெரிய: 'large' }
const MEAL: [RegExp, Meal][] = [[/\b(breakfast|kaalai unavu)\b|காலை உணவு|காலையில்/i, 'breakfast'], [/\b(morning|mid.?morning) snack\b/i, 'morning snack'], [/\b(late.?night|midnight)( snack)?\b/i, 'late-night snack'], [/\b(evening|afternoon|tea.?time) snack\b|\bsnacks?\b/i, 'evening snack'], [/\b(lunch|mathiya(?:m|na)? ?(?:sappadu|unavu)?)\b|மதிய உணவு|மதியம்/i, 'lunch'], [/\b(dinner|supper|raathiri ?(?:sappadu)?|iravu unavu)\b|இரவு உணவு|இரவு/i, 'dinner']]
const ATE = /\b(ate|eaten|eat|having|consumed|finished|saap?p?ii?t+en|sapt+en|saapt+en|sapit+en|sapten|saapten|saptachu|saaptachu)\b|சாப்பிட்டேன்|உண்டேன்|சாப்ட்டேன்/i
const DRANK = /\b(drank|drunk|drink|sipped|kudi(?:ch|th|tth)en|kudichitten|kuduchen)\b|குடித்தேன்|குடிச்சேன்/i
const WATER = /^(?:plain |drinking |warm |hot |cold )?(?:water|thanni|thannee?r|thanneer|neer)$|^தண்ணீர்$|^தண்ணி$|^நீர்$/i

const amount = (w: string): number | undefined => { const f = /^(\d+)\/(\d+)$/.exec(w); if (f && +f[2]) return +f[1] / +f[2]; return /^\d+(\.\d+)?$/.test(w) ? +w : NUM[w] }
export function said(part: string): Said | null {
  let s = part.trim().replace(/½/g, ' 1/2').replace(/¼/g, ' 1/4').replace(/¾/g, ' 3/4').replace(/(\d)\s*(ml|l|g|gm|kg|x)\b/gi, '$1 $2 ').replace(/\s+/g, ' ').replace(/^(?:some|the|about|around|like|only|just|of|my)\s+/i, '').trim(); if (!s) return null
  let qty: number | undefined, unit: string | undefined
  const take = (list: string[], from: 'start' | 'end') => {
    const w = from === 'start' ? list[0] : list.at(-1), n = w ? amount(w.toLowerCase()) : undefined
    if (n === undefined || (from === 'end' && /^(a|an|ara|half)$/i.test(w!))) return
    qty = n; if (from === 'start') list.shift(); else list.pop()
    if (from === 'start') { // "1 1/2", "half a", "two and a half", "a couple of", "half dozen"
      const next = list[0] ? amount(list[0].toLowerCase()) : undefined
      if (next !== undefined && next < 1 && !/^(half|quarter)$/i.test(list[0])) { qty += next; list.shift() } else if (next !== undefined && (/^(a|an|couple|half|quarter|dozen)$/i.test(list[0]) || /^(half|a|quarter)$/i.test(w!))) { qty *= next; list.shift() }
      if (/^x$/i.test(list[0] ?? '')) list.shift()
      if (/^and$/i.test(list[0] ?? '') && /^a$/i.test(list[1] ?? '') && /^half$/i.test(list[2] ?? '')) { qty += 0.5; list.splice(0, 3) }
    }
  }
  const list = s.split(' '); take(list, 'start')
  let size: string | undefined
  if (list[0] && SIZE[list[0].toLowerCase()] && list.length > 1 && !/^bowls?$/i.test(list[1])) { size = SIZE[list[0].toLowerCase()]; list.shift() }
  s = list.join(' ')
  const u = new RegExp(`^(${UNIT})(?:\\s+(?:of\\s+)?|$)`, 'i').exec(s)
  if (u && (qty !== undefined || s.length > u[0].length)) { unit = unitOf(u[1]); s = s.slice(u[0].length); if (qty === undefined) qty = 1 }
  else if (qty === undefined) { const back = s.split(' '); const tail = new RegExp(`^(${UNIT})$`, 'i').test(back.at(-1) ?? '') && back.length > 2 && amount(back.at(-2)!.toLowerCase()) !== undefined ? back.pop() : undefined; if (back.length > 1) take(back, 'end'); if (tail) unit = unitOf(tail); s = back.join(' ') }
  s = s.replace(/^(?:of|the)\s+/i, '').replace(/[.!?]+$/, '').trim()
  if (size) { unit ??= size; qty ??= undefined }
  return s ? { phrase: s, ...(qty !== undefined ? { qty } : {}), ...(unit ? { unit } : {}) } : null
}

const JOINED = /\b(?:with|without|no)\s+(?:milk and (?:no |without )?sugar|milk|less sugar|sugar|salt|ghee|oil)\b/i
/** Splits a list of foods without breaking names such as "tea with milk and sugar". */
export function parts(list: string): string[] {
  const kept: string[] = [], held = list.replace(new RegExp(JOINED, 'gi'), (m) => { kept.push(m); return ` §${kept.length - 1}§ ` }).replace(/peanut butter and banana/gi, 'peanut butter § banana')
  return held.split(/\s*(?:,|;|\+|&|\n|\band also\b|\band\b(?! a half)|\bplus\b|\balong with\b|\bwith\b|மற்றும்|\bkooda\b|\bapram\b|\bappuram\b)\s*/i).map((p) => p.replace(/ § /g, ' and ').replace(/§(\d+)§/g, (_, i) => kept[+i]).replace(/\s+/g, ' ').trim()).filter(Boolean)
}

/** null when the sentence is not about having eaten or drunk something. */
export function hear(text: string): Heard | null {
  let t = text.replace(/[’‘]/g, "'").trim().replace(/[.!]+$/, '').replace(/\s+/g, ' '); if (!t || t.length > 400 || /\?$/.test(t) || /^(how|what|which|why|when|should|can|could|is|are|do|does|did|will|would|who|where)\b/i.test(t)) return null
  if (/\b(didn'?t|did not|don'?t|never|haven'?t|want to|going to|will|need to|remind|plan to|before i|after i|when i)\b/i.test(t)) return null
  const drank = DRANK.test(t), ate = ATE.test(t), log = /^(?:please )?(?:log|record|track|note down)\b/i.test(t), add = /^(?:please )?add\b/i.test(t), had = /^(?:(?:for |at |my )?(?:breakfast|lunch|dinner|supper|(?:[\w-]+ )?snack)[,:]? )?(?:i|we|naan|nan)?\s*(?:just |have |'ve )?had\b/i.test(t)
  const toMeal = /\b(?:to|in|for|as) (?:my |today'?s |the )?(?:breakfast|lunch|dinner|supper|(?:\w+ )?snack|food (?:log|diary|journal)|nutrition(?: log)?|meals?)\b/i.test(t), quickWater = /^(?:add |log )?[\d.]+ ?(?:ml|l|lit(?:er|re)s?|glass(?:es)?|cups?|bottles?) (?:of )?(?:water|thanni)$/i.test(t)
  if (!(drank || ate || log || had || quickWater || (add && (toMeal || /\b(water|thanni)\b/i.test(t))))) return null
  const meal = MEAL.find(([re]) => re.test(t))?.[1], back = /\byesterday\b|\bnethu\b|நேற்று/i.test(t) ? 1 : undefined
  const clock = /\bat (\d{1,2})(?:[:.](\d{2}))? ?(am|pm)\b/i.exec(t); let hour: number | undefined; if (clock) hour = (+clock[1] % 12) + (/pm/i.test(clock[3]) ? 12 : 0) + (clock[2] ? +clock[2] / 60 : 0)
  t = t.replace(/\bat \d{1,2}(?:[:.]\d{2})? ?(?:am|pm)\b/gi, ' ').replace(/\b(?:today|yesterday|now|just now|this (?:morning|afternoon|evening)|last night|inniki|innaiku|nethu|ippo)\b|இன்று|நேற்று|இப்போது/gi, ' ')
    .replace(/\b(?:to|in|into|for|as|at|during) (?:my |today'?s |the )?(?:breakfast|lunch|dinner|supper|(?:[\w-]+ )?snacks?|food (?:log|diary|journal)|nutrition(?: log)?|meals?|log)\b/gi, ' ')
    .replace(/^\s*(?:for |at |my )?(?:breakfast|lunch|dinner|supper|(?:[\w-]+ )?snack)(?: was| i (?:ate|had))?[: ,]+/i, ' ').replace(/காலை உணவு(?:க்கு)?|மதிய உணவு(?:க்கு)?|இரவு உணவு(?:க்கு)?|காலையில்|இரவு/g, ' ')
    .replace(/^\s*(?:please )?(?:log|record|track|note down|add)(?: that)?\b/i, ' ').replace(/\b(?:i|we|naan|nan)\b(?: have| 've)?(?: just)?|\bi've\b|நான்/gi, ' ').replace(new RegExp(ATE, 'gi'), ' ').replace(new RegExp(DRANK, 'gi'), ' ').replace(/^\s*(?:just )?had\b/i, ' ').replace(/\s+/g, ' ').trim()
  const out: Heard = { items: [], certain: drank || ate || toMeal || quickWater, drank, ...(meal ? { meal } : {}), ...(back ? { back } : {}), ...(hour !== undefined ? { hour } : {}) }
  for (const p of parts(t)) {
    const s = said(p); if (!s) continue
    if (WATER.test(plain(s.phrase)) || WATER.test(s.phrase)) { const ml = waterMl(s); if (ml) out.waterMl = (out.waterMl ?? 0) + ml; else out.waterAsked = true } else out.items.push(s)
  }
  return out.items.length || out.waterMl || out.waterAsked ? out : null
}
/** A glass is taken as 250 ml and a bottle as 500 ml, and the app says so. */
export function waterMl(s: Said): number | null {
  if (s.qty === undefined) return null
  const ml = { ml: 1, l: 1000, glass: 250, cup: 240, tumbler: 150, mug: 300, bottle: 500 }[s.unit ?? '']
  return ml ? Math.round(s.qty * ml) : !s.unit && s.qty >= 50 ? s.qty : null
}
/** The answer to "how much?": "2", "one cup", "150 g". */
export const howMuch = (text: string): Said | null => { const t = text.trim().replace(/[.!]+$/, ''); if (t.length > 40) return null; const s = said(`${t} §`); return s && s.phrase === '§' && s.qty !== undefined ? s : null }
