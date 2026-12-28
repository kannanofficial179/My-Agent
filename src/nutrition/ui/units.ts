/** Everything is stored in kg and cm; only what is typed and shown changes. */
const one = (n: number) => Math.round(n * 10) / 10
export const fromKg = (kg: number, imperial: boolean) => one(imperial ? kg * 2.20462 : kg)
export const toKg = (v: number, imperial: boolean) => (imperial ? Math.round(v / 2.20462 * 100) / 100 : v)
export const fromCm = (cm: number, imperial: boolean) => one(imperial ? cm / 2.54 : cm)
export const toCm = (v: number, imperial: boolean) => (imperial ? Math.round(v * 2.54 * 10) / 10 : v)
