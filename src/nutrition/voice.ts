/** What people say to Bobo about food, water and their body. Returns an action, or null so the rest of the assistant can answer. */
import { getPendingFood, clearPendingFood, own } from '@/agent/actions/nutrition'
import { catalogue, identify } from './foods'
import { hear, howMuch, said, waterMl } from './parse'
import { nutritionPrefs } from './prefs'
import { profileOr } from './store'
import { shiftDay, dateIn } from './calc'
import { MEALS, type Goal, type Meal, type Nutrient } from './types'

export interface Ask { action: string; params: Record<string, unknown> }
const a = (action: string, params: Record<string, unknown> = {}): Ask => ({ action, params })
const NUT: [RegExp, Nutrient][] = [[/protein/, 'protein'], [/calorie|kcal|energy/, 'kcal'], [/fib(?:re|er)/, 'fibre'], [/carb/, 'carbs'], [/saturated/, 'satfat'], [/\bfat\b/, 'fat'], [/sugar/, 'sugar'], [/sodium|salt/, 'sodium'], [/iron/, 'iron'], [/calcium/, 'calcium'], [/potassium/, 'potassium'], [/b ?12/, 'b12'], [/vitamin c/, 'vitC'], [/vitamin a/, 'vitA'], [/folate/, 'folate']]
const GOAL: [RegExp, Goal][] = [[/fat loss|lose (?:some )?fat/, 'fatloss'], [/lose weight|weight management|manage my weight/, 'weight'], [/muscle/, 'muscle'], [/gain weight|weight gain/, 'gain'], [/maintain/, 'maintain'], [/skin/, 'skin'], [/hair|nail/, 'hair'], [/hydrat|more water/, 'hydration'], [/digest/, 'digestion'], [/sleep/, 'sleep'], [/endurance|strength/, 'endurance'], [/fitness|fit\b/, 'fitness'], [/habit/, 'habits'], [/balanced/, 'balance']]
const mealIn = (t: string): Meal | undefined => MEALS.find((m) => t.includes(m)) ?? (/\bsnack/.test(t) ? 'evening snack' : undefined)

/** Questions and orders. Plain sentences about having eaten go through `hear`. */
export function parseAsk(raw: string): Ask | null {
  const t = raw.toLowerCase().replace(/[’‘]/g, "'").replace(/[?!.]+$/g, '').replace(/\s+/g, ' ').trim().replace(/^(?:(?:hey|ok|okay|please|bobo|can you|could you) )+/, '').replace(/ please$/, ''), is = (...r: RegExp[]) => r.some((x) => x.test(t)); let m: RegExpExecArray | null
  const back = /\byesterday\b/.test(t) ? { date: shiftDay(dateIn(Date.now()), -1) } : {}
  if (is(/^(?:open|show|go to)(?: me)?(?: my| the)? (?:nutrition|diet|food diary|food log|wellness)(?: (?:page|tracker|app|module|dashboard))?$/, /^(?:ஊட்டச்சத்து|உணவு) ?(?:பக்கம்|டைரி)?(?: ?திற)?$/)) return a('openNutrition')
  if (is(/^(?:open|show)(?: me)? (?:my )?nutrition profile$/)) return a('openNutrition', { part: 'profile' })
  if (is(/^(?:open|show)(?: me)? (?:my |the )?(?:meal|diet|food) plan$/)) return a('openNutrition', { part: 'plan' })
  if (is(/^(?:open |use )?(?:the )?(?:meal|food) camera$/, /^(?:scan|capture|photograph|take a (?:photo|picture) of) (?:my |this |the )?(?:meal|food|plate|breakfast|lunch|dinner|snack)$/, /^sap+ad?u photo edu$/)) return a('openNutrition', { part: 'camera' })
  if (is(/^scan (?:a |the |this )?(?:barcode|packet|food packet|product)$/)) return a('openNutrition', { part: 'scan' })
  if (is(/^(?:delete|remove|undo) (?:that|the last|my last|the latest|last) (?:food|meal|food entry|meal entry|food log|water|drink)(?: entry)?$/)) return a('deleteFoodLog', /water/.test(t) ? { entry: 'water' } : {})
  if ((m = /^(?:delete|remove) (?:the |my )?(.{2,60}?) from (?:my |the )?(?:food|meal|nutrition|breakfast|lunch|dinner)(?: log| diary| journal)?$/.exec(t))) return a('deleteFoodLog', { entry: m[1] })
  if ((m = /^(?:change|correct|update|edit) (?:the |my )?(?:last (?:meal|food|entry)|(.{2,60}?)) to (.{1,60})$/.exec(t)) && (/last/.test(t) || !/(task|note|reminder|alarm|theme|name|volume|playlist|title)/.test(t))) { const h = howMuch(m[2]); if (h && (!m[1] || h.unit)) return a('updateFoodLog', { ...(m[1] ? { entry: m[1] } : {}), quantity: h.qty, ...(h.unit ? { unit: h.unit } : {}) }) }
  if (is(/^(?:how much|how many) .*\b(?:water|thanni)\b.*\b(?:drink|drank|drunk|had|today|left|need)\b/, /^(?:my )?(?:hydration|water)(?: intake| progress| summary| status)?(?: today)?$/, /^am i (?:hydrated|drinking enough)/)) return a('getHydrationSummary')
  if (is(/^(?:how much|how many|what(?:'s| is) my) .*\b(?:did i|have i|i've|my|i had|i ate|today)\b/) && !/\b(in|need|should)\b/.test(t)) { const k = NUT.find(([re]) => re.test(t)); if (k) return a('getTodayNutrition', { nutrient: k[1], ...back }) }
  if ((m = /^(?:how (?:much|many) (?:protein|calories|kcal|fib(?:re|er)|carbs?|fat|sugar|sodium|iron|calcium|nutrition) (?:is |are |are there |is there )?in|(?:calories|protein|nutrition(?:al)?(?: (?:value|facts|info))?)(?: (?:in|of|for)))(?: (?:an?|the))? (.{2,80})$/.exec(t))) { const s = said(/^(?:an?) /.test(t.slice(t.indexOf(m[1]) - 3)) ? `1 ${m[1]}` : m[1]); if (s) return a('getFoodNutrition', { food: s.phrase, ...(s.qty ? { quantity: s.qty } : {}), ...(s.unit ? { unit: s.unit } : {}) }) }
  if (is(/^(?:what|which)(?: food| all)?(?: did| have)? i (?:eat|eaten|ate|have|had|drink|drunk|log|logged)(?: for [a-z ]+)?(?: so far)?(?: today| yesterday)?$/, /^(?:show |list )?(?:my |today'?s )?(?:food|meal) (?:timeline|log|diary|journal)(?: today)?$/, /^inni(?:ki|kku) enna sap+t+en$/)) return a('getTodayFoodTimeline', back)
  if (is(/^how am i doing (?:today|with (?:my )?(?:food|diet|nutrition|eating))$/, /^(?:my |today'?s |show (?:my |today'?s ))?nutrition(?: summary| today)?(?: for today)?$/, /^(?:how is|how's) my (?:diet|nutrition|eating)(?: today)?$/)) return a('getTodayNutrition', back)
  if (is(/^(?:summari[sz]e|sum up) my (?:day of eating|food today|wellness|nutrition(?: today)?)$/, /^(?:my |daily |today'?s )*wellness summary$/)) return a('getDailyWellnessSummary')
  if (is(/\b(?:weekly|week'?s|this week|last 7 days|monthly|month'?s|last 30 days)\b.*\b(?:nutrition|diet|food|eating|wellness)\b.*(?:report|summary|review)?$/, /^(?:nutrition|diet|food|wellness) report$/) && !/\bplan\b/.test(t)) return a('getWeeklyNutritionReport', /month|30/.test(t) ? { days: 30 } : {})
  if (is(/^(?:make|create|generate|give|build|prepare)(?: me)?(?: an?| my)? .*\b(?:meal|diet|food) plan\b/, /^plan (?:my |the )?(?:meals|food|diet|week'?s meals|week of meals|week)$/, /^(?:meal|diet) plan (?:for|podu)\b/)) {
    const days = /(\d{1,2})[- ]?days?/.exec(t)?.[1] ?? (/\btoday|one day|tomorrow\b/.test(t) ? 1 : 7), have = /\b(?:with|using|i have) (?!high|more|low)([a-z, ]{3,80})$/.exec(t)?.[1]?.split(/,| and /).map((x) => x.trim()).filter((x) => x && !/protein|fib/.test(x))
    return a('generateMealPlan', { days: Math.min(14, Math.max(1, +days)), ...(have?.length ? { have } : {}), ...(/budget|cheap|low.?cost/.test(t) ? { budget: 'low' } : {}), ...(/protein/.test(t) ? { focus: 'protein' } : /fib(?:re|er)/.test(t) ? { focus: 'fibre' } : {}), ...(/quick|easy|simple/.test(t) ? { quick: true } : {}), ...(/non.?veg/.test(t) ? { diet: 'nonveg' } : /\bvegan\b/.test(t) ? { diet: 'vegan' } : /egg/.test(t) ? { diet: 'eggetarian' } : /\bveg(?:etarian)?\b/.test(t) ? { diet: 'vegetarian' } : {}) })
  }
  if (is(/^(?:save|keep) (?:my |this |the )?(?:meal|diet|food) plan$/)) return a('saveMealPlan')
  if ((m = /^(?:change|replace|swap) (?:the |my |today'?s )?(breakfast|lunch|dinner|morning snack|evening snack|snack)(?: (?:in|on|from) (?:my |the )?(?:meal |diet )?plan)?$/.exec(t))) return a('replacePlannedMeal', { meal: mealIn(m[1])! })
  if (is(/^what (?:should|can|could|do) i (?:eat|have|cook|make)\b/, /^(?:suggest|recommend)(?: me)?(?: an?| some| something)? .*\b(?:eat|food|breakfast|lunch|dinner|snack|meal)\b/, /^(?:enna sap+idalam|inni(?:ki|kku) enna sap+idalam|என்ன சாப்பிடலாம்)/)) return a('getPersonalizedFoodSuggestions', mealIn(t) ? { meal: mealIn(t)! } : {})
  if (is(/^(?:what(?:'s| is) my |calculate my |show my )(?:bmi|bmr|tdee|calorie (?:target|need|goal)s?|nutrition targets?|daily calories)$/, /^how many calories (?:do|should) i (?:need|eat)(?: a day| per day| daily)?$/, /^how much protein (?:do|should) i (?:need|eat)(?: a day| per day| daily)?$/)) return a('calculateNutritionTargets')
  if (is(/^(?:what are |show )?my (?:wellness|nutrition|diet|health) goals$/)) return a('getWellnessGoals')
  if ((m = /^(?:my (?:wellness |nutrition |diet |health )?goal is|i want|add (?:the |a )?(?:wellness|nutrition|health) goal)(?: to)? (.{3,120})$/.exec(t)) && !/\b(remind|play|song|task|note|movie|chess)\b/.test(t)) { const g = GOAL.filter(([re]) => re.test(m![1])).map(([, x]) => x); if (g.length) return a('updateWellnessGoals', { add: g }) }
  if ((m = /^(?:set|change) my (?:daily )?(water|protein|fib(?:re|er))(?: goal| target)? to ([\d.]+) ?(ml|l|lit(?:er|re)s?|g|grams?)?$/.exec(t))) { const v = +m[2] * (/^l/.test(m[3] ?? '') || (m[1] === 'water' && +m[2] < 10) ? 1000 : 1); return a('updateWellnessGoals', m[1] === 'water' ? { waterMl: v } : m[1] === 'protein' ? { proteinG: v } : { fibreG: v }) }
  if ((m = /^(?:i(?:'m| am)|i have an?) allerg(?:ic|y) to (.{2,80})$/.exec(t))) return a('updateNutritionProfile', { addAllergies: m[1].split(/,| and /).map((x) => x.trim()).filter(Boolean) })
  if ((m = /^i(?: am|'m) (?:a )?(vegetarian|vegan|eggetarian|non.?veg(?:etarian)?)$/.exec(t))) return a('updateNutritionProfile', { diet: /^non/.test(m[1]) ? 'nonveg' : m[1] })
  if ((m = /^(?:my weight is|i weigh|log (?:my )?weight(?: as| of)?|weight) ([\d.]+) ?(kg|kgs|kilos?|lb|lbs|pounds?)$/.exec(t))) return a('logBodyMeasurement', { weightKg: Math.round(+m[1] * (/^(lb|pound)/.test(m[2]) ? 0.4536 : 1) * 10) / 10 })
  if ((m = /^i (?:walked|did a walk)(?: for)? (\d{1,3}) ?min(?:ute)?s?$/.exec(t))) return a('logBodyMeasurement', { walkMin: +m[1] })
  if ((m = /^i (?:exercised|worked out)(?: for)? (\d{1,3}) ?min(?:ute)?s?$/.exec(t))) return a('logBodyMeasurement', { exerciseMin: +m[1] })
  if ((m = /^i slept(?: for)? ([\d.]+) ?h(?:ou)?rs?$/.exec(t))) return a('logBodyMeasurement', { sleepH: +m[1] })
  if (is(/^(?:show |how is )?my (?:weight|body) (?:progress|history|trend)$/)) return a('getBodyProgress')
  if (is(/^motivate me to (?:eat|drink|log) .{2,30}$/) || is(/^(?:give me )?(?:some )?(?:food|wellness|diet) motivation$/)) return a('getDailyMotivation')
  if (is(/^another idea$/)) return a('getPersonalizedFoodSuggestions', { meal: 'dinner' })
  if ((m = /^(?:search|find|look up)(?: for)? (.{2,60}) in (?:the )?(?:food list|foods|food database)$/.exec(t))) return a('searchFood', { query: m[1] })
  return null
}

export async function nutritionAsk(text: string): Promise<Ask | null> {
  // Switched off: only opening it is understood, and the answer says where to switch it on.
  if (!nutritionPrefs().enabled) { const q = parseAsk(text); return q?.action === 'openNutrition' ? q : null }
  const p = getPendingFood()
  if (p) {
    const how = howMuch(text), later = { ...(p.meal ? { meal: p.meal } : {}), ...(p.daysAgo ? { daysAgo: p.daysAgo } : {}), ...(p.hour !== undefined ? { hour: p.hour } : {}), ...(p.waterMl ? { waterMl: p.waterMl } : {}) }
    if (p.what === 'water' && how) { const ml = waterMl(how); if (ml) return a('logWater', { ml, ...(p.daysAgo ? { daysAgo: p.daysAgo } : {}), ...(p.hour !== undefined ? { hour: p.hour } : {}) }) }
    if (p.what === 'amount' && how) return a(p.drink ? 'logDrink' : 'logFood', { ...later, items: p.items.map((x, i) => (i === p.ask ? { ...x, quantity: how.qty, ...(how.unit ? { unit: how.unit } : {}) } : x)) })
    if (p.what === 'food') { const pick = p.choices?.find((c) => c.toLowerCase() === text.trim().toLowerCase()) ?? p.choices?.[+text.trim() - 1]; if (pick) return a(p.drink ? 'logDrink' : 'logFood', { ...later, items: p.items.map((x, i) => (i === p.ask ? { ...x, food: pick } : x)) }) }
    if (/^(?:no|cancel|stop|forget it|never ?mind|venam|vendam)\b/i.test(text.trim())) { clearPendingFood(); return null }
    clearPendingFood()                                      // something else was said: that comes first
  }
  const q = parseAsk(text); if (q) return q
  const h = hear(text); if (!h) return null
  const later = { ...(h.meal ? { meal: h.meal } : {}), ...(h.back ? { daysAgo: h.back } : {}), ...(h.hour !== undefined ? { hour: h.hour } : {}) }
  if (!h.items.length) return a('logWater', { ...(h.waterMl ? { ml: h.waterMl } : {}), ...(h.back ? { daysAgo: h.back } : {}), ...(h.hour !== undefined ? { hour: h.hour } : {}) })
  const cat = await catalogue(), hits = h.items.map((i) => identify(cat, i.phrase, { cuisines: profileOr().cuisines, own: own() }))
  // "I had a meeting", "log my workout": only a sentence whose words are all foods is taken without an eating word.
  if (!h.certain && !hits.every((x) => x?.sure)) return null; if (!hits.some(Boolean)) return h.certain && /\b(ate|eaten|saap|sapt|drank)/i.test(text) ? a('logFood', { ...later, items: h.items.map((i) => ({ food: i.phrase, ...(i.qty ? { quantity: i.qty } : {}), ...(i.unit ? { unit: i.unit } : {}) })) }) : null
  const drink = hits.every((x) => x?.food.liquid)
  return a(drink ? 'logDrink' : 'logFood', { ...later, items: h.items.map((i) => ({ food: i.phrase, ...(i.qty !== undefined ? { quantity: i.qty } : {}), ...(i.unit ? { unit: i.unit } : {}) })), ...(h.waterMl ? { waterMl: h.waterMl } : {}) })
}
