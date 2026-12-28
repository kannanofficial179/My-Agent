/**
 * Personal targets, all worked out on the device from published formulas. Every number says where it comes from, and the cautious cases
 * (under 18, pregnancy, breastfeeding, a history of an eating disorder, some conditions) never get a weight-loss or calorie prescription.
 */
import { ACTIVITY, type Profile } from './types'

export type Basis = 'measured' | 'reported' | 'estimated' | 'reference' | 'clinician' | 'chosen'
export const BASIS: Record<Basis, string> = { measured: 'Measured', reported: 'Told by you', estimated: 'Estimated by formula', reference: 'General reference', clinician: 'From your doctor or dietitian', chosen: 'Chosen by you' }
export interface Target { low?: number; high?: number; goal: number; basis: Basis; note: string; /** Something to stay under, not to reach. */ limit?: boolean }
export interface Targets {
  age: number | null; minor: boolean; /** Reasons for leaving the energy target to a professional. */ careful: string[]
  bmi: number | null; bmiNote: string; bmr: Target | null; tdee: Target | null
  kcal: Target | null; protein: Target; carbs: Target | null; fat: Target | null; fibre: Target; water: Target; sodium: Target; satfat: Target | null
  calcium: Target; iron: Target; potassium: Target; vitA: Target; vitC: Target; b12: Target; folate: Target
  notes: string[]
}
const SERIOUS = /kidney|renal|dialysis|diabet|sugar problem|heart|cardiac|liver|cancer|gout|thyroid|crohn|colitis|celiac|coeliac|hypertension|high blood pressure|\bbp\b|stroke|transplant|pcos|bariatric/i
export const ageOf = (born: string | undefined, now = Date.now()): number | null => {
  if (!born) return null
  const [y, m, d] = born.split('-').map(Number); if (!y) return null
  const t = new Date(now); if (!m) return t.getFullYear() - y
  return t.getFullYear() - y - (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < (d || 1)) ? 1 : 0)
}
const r = (n: number, to = 1) => Math.round(n / to) * to
const ref = (goal: number, note: string, more: Partial<Target> = {}): Target => ({ goal, basis: 'reference', note, ...more })

export function carefulReasons(p: Profile, age = ageOf(p.born)): string[] {
  const out: string[] = []
  if (age !== null && age < 18) out.push('You are under 18 and still growing')
  if (p.pregnancy === 'pregnant') out.push('You are pregnant'); if (p.pregnancy === 'breastfeeding') out.push('You are breastfeeding')
  if (p.eatingHistory) out.push('You told us about a past eating disorder')
  const c = p.conditions.filter((x) => SERIOUS.test(x)); if (c.length) out.push(`You told us about ${c.join(', ')}`)
  return out
}
/** Goals a careful case must not be pushed towards. */
export const losing = (p: Profile) => p.goals.includes('fatloss') || (p.goals.includes('weight') && !!p.targetWeightKg && !!p.weightKg && p.targetWeightKg < p.weightKg)

export function targets(p: Profile, now = Date.now()): Targets {
  const age = ageOf(p.born, now), minor = age !== null && age < 18, careful = carefulReasons(p, age), notes: string[] = []
  const h = p.heightCm, w = p.weightKg, female = p.sex === 'female', male = p.sex === 'male', either = <T,>(f: T, m: T, mid: T): T => (female ? f : male ? m : mid)
  const bmi = h && w ? r(w / (h / 100) ** 2 * 10) / 10 : null
  const bmiNote = bmi === null ? 'Add your height and weight to see this.' : minor ? 'Adult BMI groups don’t apply under 18. A doctor reads it from growth charts for age.'
    : p.pregnancy === 'pregnant' ? 'BMI groups don’t apply during pregnancy.'
    : `BMI compares weight with height only. It can’t tell muscle from fat, so read it as one rough sign.${p.country === 'India' ? ' For Asian adults the World Health Organization also points to 23 and 27.5 as levels where health risk starts to rise.' : ''} ${bmi < 18.5 ? 'Yours is below the usual adult range of 18.5 to 24.9.' : bmi < 25 ? 'Yours is inside the usual adult range of 18.5 to 24.9.' : 'Yours is above the usual adult range of 18.5 to 24.9.'}`

  let bmr: Target | null = null, tdee: Target | null = null, kcal: Target | null = null
  if (h && w && age !== null && !minor) {
    const base = 10 * w + 6.25 * h - 5 * age, lo = base + (male ? 5 : -161), hi = base + (female ? -161 : 5), mid = (lo + hi) / 2, f = ACTIVITY[p.activity][1]
    bmr = { goal: r(mid, 10), low: r(lo, 10), high: r(hi, 10), basis: 'estimated', note: `Mifflin-St Jeor formula from your age, height and weight.${p.sex ? '' : ' Without sex it is a range; the middle is used.'} It can be 10% off for any one person.` }
    tdee = { goal: r(mid * f, 10), low: r(mid * f * 0.9, 10), high: r(mid * f * 1.1, 10), basis: 'estimated', note: `Resting energy × ${f} for “${ACTIVITY[p.activity][0].toLowerCase()}”.` }
    if (!careful.length) {
      const day = mid * f, floor = Math.max(mid, either(1200, 1500, 1350))
      let goal = day, note = 'Enough to keep your weight steady at your activity level.'
      if (losing(p)) {
        if (bmi !== null && bmi < 20) { note = 'Your weight is already at the lower end for your height, so no reduction is suggested.'; notes.push(note) }
        else { goal = Math.max(floor, day - Math.min(500, day * 0.15)); note = `A small reduction of about ${r(day - goal, 10)} kcal a day from your estimated needs. Slow and steady is easier to keep.` }
      } else if (p.goals.includes('gain') || p.goals.includes('muscle')) { const up = Math.min(350, day * 0.1); goal = day + up; note = `About ${r(up, 10)} kcal above your estimated needs, to support gradual gain with training.` }
      kcal = { goal: r(goal, 10), low: r(goal * 0.93, 10), high: r(goal * 1.07, 10), basis: 'estimated', note }
    }
  }
  if (careful.length) notes.push(`${careful.join('. ')}. No calorie or weight-loss target is set for you here. ${minor ? 'Please plan food changes with a parent or guardian and a doctor or dietitian.' : 'Please agree targets with your doctor or a dietitian; you can enter what they tell you.'}`)

  // Protein by body weight; above a BMI of 30 the weight at BMI 25 is used so the figure stays sensible.
  const lean = w && h ? (bmi! > 30 ? 25 * (h / 100) ** 2 : w) : w ?? null, kidney = p.conditions.some((c) => /kidney|renal|dialysis/i.test(c))
  const [pl, ph] = minor ? [0.85, 1.0] : p.pregnancy ? [1.1, 1.3] : (age ?? 0) >= 65 ? [1.0, 1.2] : p.goals.includes('muscle') ? [1.4, 1.8] : p.goals.some((g) => ['endurance', 'fatloss', 'fitness'].includes(g)) ? [1.1, 1.5] : [0.83, 1.2]
  const protein: Target = kidney ? ref(lean ? r(lean * 0.8) : 50, 'With a kidney condition the right amount of protein is a medical decision. This is only the general reference.')
    : lean ? { low: r(lean * pl), high: r(lean * ph), goal: r(lean * (pl + ph) / 2), basis: 'estimated', note: `${pl} to ${ph} g for each kg of body weight${bmi! > 30 ? ' (using a reference weight for your height)' : ''}.` } : ref(either(46, 56, 50), 'General adult reference. Add your weight for your own figure.')
  const e = kcal?.goal ?? tdee?.goal ?? null
  const carbs = e ? { low: r(e * 0.45 / 4), high: r(e * 0.65 / 4), goal: r(e * 0.55 / 4), basis: 'estimated' as const, note: '45 to 65% of energy.' } : null
  const fat = e ? { low: r(e * 0.2 / 9), high: r(e * 0.35 / 9), goal: r(e * 0.28 / 9), basis: 'estimated' as const, note: '20 to 35% of energy.' } : null
  const kid = age ?? 14
  const fibre = minor ? ref(kid < 4 ? 14 : kid < 9 ? 20 : 26, 'General reference for this age.') : ref(e ? r(e * 14 / 1000) : either(25, 30, 28), e ? '14 g for every 1,000 kcal.' : 'General adult reference.')
  let ml = minor ? (kid < 9 ? 1200 : 1500) : either(1600, 2000, 1800), why = 'About what adults need from drinks in a mild climate'
  if (!minor && p.pregnancy) { ml += p.pregnancy === 'breastfeeding' ? 700 : 300; why += ', more for pregnancy or breastfeeding' }
  if (!minor && (p.activity === 'very' || p.activity === 'extreme')) { ml += 400; why += ', more for your activity' }
  if (p.country === 'India') { ml += 300; why += ', with a little more for hot weather' }
  let water: Target = ref(r(ml, 50), `${why}. Thirst, heat, exercise and health change it.`)
  if (p.conditions.some((c) => /kidney|renal|heart|cardiac|dialysis/i.test(c))) { water.note = 'Heart and kidney conditions can need a fluid limit. Please use the amount your doctor gives you.'; notes.push(water.note) }
  const teen = minor && kid >= 9, preg = p.pregnancy === 'pregnant'
  const out: Targets = {
    age, minor, careful, bmi, bmiNote, bmr, tdee, kcal, protein, carbs, fat, fibre, water,
    sodium: ref(2000, 'World Health Organization: under 2,000 mg a day, about one level teaspoon of salt.', { limit: true }), satfat: e ? { goal: r(e * 0.1 / 9), basis: 'estimated', note: 'Under 10% of energy.', limit: true } : null,
    calcium: ref(teen ? 1300 : 1000, 'General daily reference.'), iron: ref(preg ? 27 : either((age ?? 30) > 50 ? 8 : 18, teen ? 11 : 8, 14), 'General daily reference. Iron from plants is absorbed less well.'), potassium: ref(either(2600, 3400, 3000), 'General daily reference.'),
    vitA: ref(either(700, 900, 800), 'General daily reference.'), vitC: ref(either(75, 90, 80), 'General daily reference.'), b12: ref(2.4, 'General daily reference. Found almost only in animal foods and fortified ones.'), folate: ref(preg ? 600 : 400, 'General daily reference.'), notes,
  }
  for (const k of ['kcal', 'protein', 'fibre', 'water', 'sodium'] as const) {
    const mine = p.own[k]; if (!mine) continue
    // A number the person picked must not undo the careful cases; a clinician's can.
    if (k === 'kcal' && mine.by === 'you' && (careful.length || (bmr && mine.value < Math.max(bmr.goal, either(1200, 1500, 1350))))) { notes.push(careful.length ? 'Your own calorie number isn’t used here. A number from your doctor or dietitian would be.' : 'Your own calorie number is below what your body uses at rest, so it isn’t used.'); continue }
    out[k] = { goal: mine.value, basis: mine.by === 'clinician' ? 'clinician' : 'chosen', note: mine.by === 'clinician' ? 'Entered as advice from your doctor or dietitian.' : 'Set by you.', ...(k === 'sodium' ? { limit: true } : {}) }
  }
  if (out.kcal && e !== out.kcal.goal) { const k = out.kcal.goal; out.carbs = { low: r(k * 0.45 / 4), high: r(k * 0.65 / 4), goal: r(k * 0.55 / 4), basis: 'estimated', note: '45 to 65% of energy.' }; out.fat = { low: r(k * 0.2 / 9), high: r(k * 0.35 / 9), goal: r(k * 0.28 / 9), basis: 'estimated', note: '20 to 35% of energy.' } }
  water = out.water
  return out
}
/** Drinking a lot of water quickly is unsafe. */
export const tooMuchWater = (dayMl: number, lastHourMl: number, goal: number): string | null =>
  lastHourMl > 1000 ? 'That is more than a litre within an hour. Drinking that fast can be harmful, so take the next glass slowly.' : dayMl > Math.max(4000, goal * 1.8) ? 'That is a lot of water for one day. More isn’t better; drink when you are thirsty.' : null
