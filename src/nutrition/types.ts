/** Hobbay Nutrition & Wellness: one shape for everything that is logged, one owner per record. */
import type { Cuisine } from './data/dishes'

/** The order of the 15 values in the reference tables. */
export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fibre', 'sugar', 'sodium', 'satfat', 'calcium', 'iron', 'potassium', 'vitA', 'vitC', 'b12', 'folate'] as const
export type Nutrient = (typeof NUTRIENTS)[number]
/** null = the source does not say. It is never treated as zero when shown. */
export type Nutrients = Record<Nutrient, number | null>
export const NUTRIENT_INFO: Record<Nutrient, { label: string; unit: string; digits: number }> = {
  kcal: { label: 'Calories', unit: 'kcal', digits: 0 }, protein: { label: 'Protein', unit: 'g', digits: 0 }, carbs: { label: 'Carbohydrate', unit: 'g', digits: 0 }, fat: { label: 'Fat', unit: 'g', digits: 0 }, fibre: { label: 'Fibre', unit: 'g', digits: 0 }, sugar: { label: 'Sugar', unit: 'g', digits: 0 }, sodium: { label: 'Sodium', unit: 'mg', digits: 0 }, satfat: { label: 'Saturated fat', unit: 'g', digits: 1 },
  calcium: { label: 'Calcium', unit: 'mg', digits: 0 }, iron: { label: 'Iron', unit: 'mg', digits: 1 }, potassium: { label: 'Potassium', unit: 'mg', digits: 0 }, vitA: { label: 'Vitamin A', unit: 'µg', digits: 0 }, vitC: { label: 'Vitamin C', unit: 'mg', digits: 0 }, b12: { label: 'Vitamin B12', unit: 'µg', digits: 1 }, folate: { label: 'Folate', unit: 'µg', digits: 0 },
}

export type Source = 'usda' | 'ifct' | 'recipe' | 'label' | 'barcode' | 'custom'
export const SOURCE_NAME: Record<Source, string> = {
  usda: 'USDA FoodData Central', ifct: 'Indian Food Composition Tables 2017 (National Institute of Nutrition)', recipe: 'Worked out from a typical home recipe, using USDA and Indian Food Composition Tables values', label: 'The packet’s own label, as you confirmed it', barcode: 'Open Food Facts, a public product list', custom: 'Entered by you',
}
/** How the food was cooked: moves the added oil, ghee, coconut and sugar of a recipe, nothing else. */
export type Style = 'light' | 'usual' | 'rich'
export interface Portion { unit: string; grams: number }
export interface Food {
  /** u… USDA, i… Indian tables, d… dish recipe, c… made by you, b… barcode */
  id: string
  name: string; ta?: string; also: string[]; group: string; source: Source; cuisine: Cuisine
  per100: Nutrients; portions: Portion[]; usual: number; liquid: boolean
  /** Only for dishes and own recipes. */ ingredients?: { name: string; grams: number }[]
  brand?: string; barcode?: string; allergens?: string[]
}

export const MEALS = ['breakfast', 'morning snack', 'lunch', 'evening snack', 'dinner', 'late-night snack'] as const
export type Meal = (typeof MEALS)[number]
export type EntryType = 'FOOD' | 'DRINK' | 'WATER' | 'CUSTOM_MEAL'
export interface Item {
  foodId: string; name: string; ta?: string; grams: number
  /** What the person said: "2 medium", "1 cup". */ qty: number; unit: string
  style?: Style; n: Nutrients; /** Likely range for the energy, when the recipe or the amount is uncertain. */ low?: number; high?: number
  source: Source; /** 0–1 from a photo; absent when the person chose the food. */ confidence?: number; /** The person changed what was recognised. */ corrected?: boolean
}
interface Row { id: string; owner: string; updatedAt: number; /** Deleted, kept only so another device learns of it. */ gone?: boolean }
export interface LogEntry extends Row {
  kind: 'log'; type: EntryType; at: number; /** Local calendar day where it was eaten. */ date: string; tz: string
  meal?: Meal; items: Item[]; /** Plain water, ml. */ ml?: number; photos: string[]; note?: string
  method: 'search' | 'photo' | 'manual' | 'bobo' | 'barcode' | 'label' | 'plan' | 'again'
  /** Same action, same key: saving twice keeps one record. */ key: string; createdAt: number
}
export interface BodyEntry extends Row { kind: 'body'; at: number; date: string; weightKg?: number; waistCm?: number; exerciseMin?: number; walkMin?: number; sleepH?: number; energy?: 1 | 2 | 3 | 4 | 5; note?: string }
export interface OwnFood extends Row { kind: 'food'; food: Food }
export interface Favourite extends Row { kind: 'favourite'; name: string; type: EntryType; meal?: Meal; items: Item[] }
/** "One dosa at our house is 80 g": the person's own size for a unit of a food. */
export interface Serving extends Row { kind: 'serving'; foodId: string; unit: string; grams: number }
export interface PlannedMeal { id: string; meal: Meal; name: string; items: Item[]; why: string; state: 'planned' | 'accepted' | 'done'; logId?: string }
export interface PlanDay { date: string; meals: PlannedMeal[] }
export interface Plan extends Row { kind: 'plan'; createdAt: number; days: PlanDay[]; saved: boolean; /** Ingredient ids ticked in the shopping list. */ bought: string[] }

export const GOALS = {
  weight: 'Healthy weight management', fatloss: 'Fat loss', muscle: 'Build muscle', fitness: 'General fitness', endurance: 'Strength and endurance', gain: 'Healthy weight gain', balance: 'Balanced nutrition', habits: 'Better eating habits', skin: 'Healthy-looking skin', hair: 'Hair and nails', hydration: 'Drink enough water', sleep: 'Better sleep', digestion: 'Digestive comfort', maintain: 'Maintain my weight',
} as const
export type Goal = keyof typeof GOALS
export const ACTIVITY = { sedentary: ['Mostly sitting', 1.2], light: ['Lightly active', 1.375], moderate: ['Moderately active', 1.55], very: ['Very active', 1.725], extreme: ['Extremely active', 1.9] } as const
export type Activity = keyof typeof ACTIVITY
export type DietKind = 'vegetarian' | 'vegan' | 'eggetarian' | 'nonveg' | 'other'
export interface Profile extends Row {
  kind: 'profile'; createdAt: number; country: string; units: 'metric' | 'imperial'
  /** ISO date, or only a birth year when that is all the person wants to give. */ born?: string; sex?: 'female' | 'male'
  heightCm?: number; weightKg?: number; waistCm?: number
  diet: DietKind; activity: Activity; exercisePerWeek?: number; routine?: string; sleepH?: number; waterMl?: number
  likes: string[]; allergies: string[]; avoid: string[]; goals: Goal[]; customGoal?: string; targetWeightKg?: number
  // Optional, and only used to be more careful.
  conditions: string[]; medicines?: string; pregnancy?: 'pregnant' | 'breastfeeding'; eatingHistory?: boolean; clinician?: string; guardian?: boolean
  /** What a doctor or dietitian told them, or a target they chose. */ own: Partial<Record<'kcal' | 'protein' | 'fibre' | 'water' | 'sodium', { value: number; by: 'clinician' | 'you' }>>
  hideCalories: boolean
  // Food culture
  cuisines: Cuisine[]; foodLanguage: 'both' | 'english' | 'tamil'; cooking: 'home' | 'restaurant'; ingredients: string[]; budget: 'low' | 'medium' | 'any'
  /** Consent to send meal photos: absent means no. */ photoAi?: number; keepPhotos: boolean; cloud?: boolean
}
export type NutritionRow = LogEntry | BodyEntry | OwnFood | Favourite | Serving | Plan | Profile
/** Kept on this device only: never in a backup, never in the cloud copy. */
export interface MealPhoto { id: string; owner: string; blob: Blob; thumb: Blob; at: number }
export const EMPTY: Nutrients = Object.fromEntries(NUTRIENTS.map((k) => [k, null])) as Nutrients
