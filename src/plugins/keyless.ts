/** Plugins that need no account or key: weather (Open-Meteo) and currency rates (Frankfurter). Each is off until you switch it on. */
export interface SimpleConfig { enabled: boolean; city?: string; lat?: number; lon?: number; place?: string; tz?: string }
const K = { weather: 'hobbay-plugin-weather', currency: 'hobbay-plugin-currency' } as const
export const loadSimple = (id: keyof typeof K): SimpleConfig => { try { return { enabled: false, ...(JSON.parse(localStorage.getItem(K[id]) ?? '{}') as Partial<SimpleConfig>) } } catch { return { enabled: false } } }
export const patchSimple = (id: keyof typeof K, p: Partial<SimpleConfig>) => { const c = { ...loadSimple(id), ...p }; try { localStorage.setItem(K[id], JSON.stringify(c)) } catch { /* storage unavailable */ } return c }

export class PluginError extends Error { constructor(public code: 'not-enabled' | 'not-found' | 'blocked' | 'failed' | 'need-input', message: string) { super(message) } }
async function getJson(url: string): Promise<unknown> {
  let res: Response
  try { res = await fetch(url, { headers: { Accept: 'application/json' } }) } catch { throw new PluginError('blocked', typeof navigator !== 'undefined' && navigator.onLine === false ? 'You’re offline, so I can’t reach the internet for that.' : 'I could not reach the service right now.') }
  if (!res.ok) throw new PluginError('failed', `The service answered with an error (${res.status}).`)
  return res.json()
}

// ------------------------------------------------------------------------------------------------ weather
const WMO: Record<number, string> = { 0: 'clear sky', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 80: 'rain showers', 81: 'rain showers', 82: 'heavy showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with hail' }
export const weatherWord = (code: number) => WMO[code] ?? 'unsettled weather'
export interface Weather { place: string; now: { temp: number; feels: number; humidity: number; wind: number; text: string }; today: { max: number; min: number; rain: number }; tomorrow: { max: number; min: number; rain: number; text: string } }

export async function geocode(city: string): Promise<{ lat: number; lon: number; place: string }> {
  const r = (await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`)) as { results?: { latitude: number; longitude: number; name: string; admin1?: string; country?: string }[] }
  const g = r.results?.[0]; if (!g) throw new PluginError('not-found', `I couldn’t find a place called “${city}”.`)
  return { lat: g.latitude, lon: g.longitude, place: [g.name, g.admin1, g.country].filter(Boolean).join(', ') }
}
export async function fetchWeather(cityIn?: string): Promise<Weather> {
  const c = loadSimple('weather'); if (!c.enabled) throw new PluginError('not-enabled', 'The Weather plugin is switched off. Turn it on in Settings → Plugins.')
  const city = (cityIn ?? c.city ?? '').trim()
  if (!city) throw new PluginError('need-input', 'Which city? Say “weather in Chennai”, or set your city in Settings → Plugins.')
  let { lat, lon, place } = c.lat !== undefined && !cityIn && c.place ? { lat: c.lat, lon: c.lon!, place: c.place } : await geocode(city)
  if (!cityIn && c.lat === undefined) patchSimple('weather', { lat, lon, place })
  const j = (await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=auto&forecast_days=2`)) as {
    current?: { temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; weather_code: number; wind_speed_10m: number }
    daily?: { temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[]; weather_code: number[] } }
  if (!j.current || !j.daily) throw new PluginError('failed', 'The weather service returned no data.')
  const d = j.daily; place = place || city; void lon
  return { place, now: { temp: Math.round(j.current.temperature_2m), feels: Math.round(j.current.apparent_temperature), humidity: j.current.relative_humidity_2m, wind: Math.round(j.current.wind_speed_10m), text: weatherWord(j.current.weather_code) },
    today: { max: Math.round(d.temperature_2m_max[0]), min: Math.round(d.temperature_2m_min[0]), rain: d.precipitation_probability_max[0] ?? 0 }, tomorrow: { max: Math.round(d.temperature_2m_max[1]), min: Math.round(d.temperature_2m_min[1]), rain: d.precipitation_probability_max[1] ?? 0, text: weatherWord(d.weather_code[1]) } }
}

// ------------------------------------------------------------------------------------------------ currency
const CUR: Record<string, string> = { usd: 'USD', dollar: 'USD', dollars: 'USD', '$': 'USD', inr: 'INR', rupee: 'INR', rupees: 'INR', rs: 'INR', '₹': 'INR', eur: 'EUR', euro: 'EUR', euros: 'EUR', gbp: 'GBP', pound: 'GBP', pounds: 'GBP', jpy: 'JPY', yen: 'JPY', aed: 'AED', dirham: 'AED', dirhams: 'AED', aud: 'AUD', cad: 'CAD', sgd: 'SGD', chf: 'CHF', cny: 'CNY', yuan: 'CNY', myr: 'MYR', ringgit: 'MYR' }
export const currencyCode = (w: string) => CUR[w.toLowerCase()] ?? null
export async function convertCurrency(amount: number, from: string, to: string): Promise<{ amount: number; from: string; to: string; value: number; date: string }> {
  if (!loadSimple('currency').enabled) throw new PluginError('not-enabled', 'The Currency plugin is switched off. Turn it on in Settings → Plugins.')
  if (from === to) return { amount, from, to, value: amount, date: '' }
  const j = (await getJson(`https://api.frankfurter.app/latest?amount=${amount}&from=${from}&to=${to}`)) as { rates?: Record<string, number>; date?: string }
  const v = j.rates?.[to]; if (typeof v !== 'number') throw new PluginError('not-found', `I don’t have a rate for ${from} → ${to}.`)
  return { amount, from, to, value: v, date: j.date ?? '' }
}
