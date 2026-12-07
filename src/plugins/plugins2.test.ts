import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { convertCurrency, currencyCode, fetchWeather, patchSimple, loadSimple } from './keyless'
import { acceptGoogleToken, fetchCalendarDay, fetchGmailUnread, googleAuthUrl, GSCOPES, patchGoogle, loadGoogle } from './google'
import { parseCalendar, parseCurrency, parseMail, parseWeather, route } from '@/agent/pluginFlow'
import { patchZoho } from './zoho'
import { handleMessage } from '@/agent/dialogue'
import { dropContextCache } from '@/agent/context'

const json = (data: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status }))
let urls: string[] = []
const WEATHER = { current: { temperature_2m: 31.4, apparent_temperature: 36.2, relative_humidity_2m: 70, weather_code: 2, wind_speed_10m: 12.3 }, daily: { temperature_2m_max: [33.1, 32], temperature_2m_min: [26, 25.2], precipitation_probability_max: [20, 60], weather_code: [2, 63] } }
function mock(routes: Record<string, () => Promise<Response>>) {
  vi.stubGlobal('fetch', vi.fn((url: string) => { urls.push(url); const k = Object.keys(routes).find((r) => url.includes(r)); return k ? routes[k]() : json({}, 404) }))
}
const NOW = new Date(2026, 11, 7, 10, 0)
beforeEach(() => { localStorage.clear(); urls = []; dropContextCache(); Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }) })
afterEach(() => { vi.unstubAllGlobals() })

describe('Weather plugin', () => {
  it('is off by default and does not call the network', async () => { mock({}); await expect(fetchWeather('Chennai')).rejects.toMatchObject({ code: 'not-enabled' }); expect(urls).toEqual([]) })
  it('looks up the city, remembers its position, returns current + tomorrow', async () => {
    patchSimple('weather', { enabled: true, city: 'Chennai' })
    mock({ 'geocoding-api': () => json({ results: [{ latitude: 13.08, longitude: 80.27, name: 'Chennai', admin1: 'Tamil Nadu', country: 'India' }] }), 'api.open-meteo.com/v1/forecast': () => json(WEATHER) })
    const w = await fetchWeather(); expect(w.place).toBe('Chennai, Tamil Nadu, India'); expect(w.now).toMatchObject({ temp: 31, feels: 36, text: 'partly cloudy' }); expect(w.tomorrow).toMatchObject({ text: 'rain', rain: 60, max: 32 })
    expect(loadSimple('weather').lat).toBe(13.08); await fetchWeather(); expect(urls.filter((u) => u.includes('geocoding')).length).toBe(1)
  })
  it('asks for a city when none is known; says when a place is not found; explains offline', async () => {
    patchSimple('weather', { enabled: true }); await expect(fetchWeather()).rejects.toMatchObject({ code: 'need-input' })
    mock({ 'geocoding-api': () => json({}) }); await expect(fetchWeather('Nowhereville')).rejects.toMatchObject({ code: 'not-found' })
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('x')))); Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }); await expect(fetchWeather('Chennai')).rejects.toThrow(/offline/)
  })
  it('assistant: "weather in Chennai" answers with real data; off → tells you where to enable it', async () => {
    const off = await handleMessage('weather in Chennai', { now: NOW }); expect(off.ok).toBe(false); expect(off.text).toMatch(/Settings → Plugins/)
    patchSimple('weather', { enabled: true }); mock({ 'geocoding-api': () => json({ results: [{ latitude: 1, longitude: 2, name: 'Chennai', country: 'India' }] }), 'api.open-meteo.com/v1/forecast': () => json(WEATHER) })
    const r = await handleMessage('weather in Chennai', { now: NOW }); expect(r.ok).toBe(true); expect(r.text).toMatch(/Weather in Chennai, India: 31°C and partly cloudy/)
  })
})

describe('Currency plugin', () => {
  it('converts with the latest published rate and says where it comes from', async () => {
    patchSimple('currency', { enabled: true }); mock({ 'frankfurter.app': () => json({ rates: { INR: 8350 }, date: '2026-12-05' }) })
    const r = await handleMessage('100 usd to inr', { now: NOW }); expect(r.ok).toBe(true); expect(r.text).toMatch(/100 USD = 8,350 INR/); expect(urls[0]).toContain('amount=100&from=USD&to=INR')
  })
  it('off by default; unknown rate fails honestly', async () => {
    await expect(convertCurrency(1, 'USD', 'INR')).rejects.toMatchObject({ code: 'not-enabled' }); patchSimple('currency', { enabled: true }); mock({ 'frankfurter.app': () => json({ rates: {} }) }); await expect(convertCurrency(1, 'USD', 'INR')).rejects.toMatchObject({ code: 'not-found' })
  })
  it('understands names and symbols', () => { expect(currencyCode('Dollars')).toBe('USD'); expect(currencyCode('₹')).toBe('INR'); expect(parseCurrency('50 euro in rupees')).toEqual({ amount: 50, from: 'EUR', to: 'INR' }); expect(parseCurrency('dollar rate evlo?')).toEqual({ amount: 1, from: 'USD', to: 'INR' }); expect(parseCurrency('play 3 songs')).toBeNull() })
})

describe('Google plugin (Gmail + Calendar)', () => {
  it('sign-in address is read-only and tagged for Google', () => {
    const u = new URL(googleAuthUrl({ enabled: true, clientId: ' abc.apps.googleusercontent.com ' })); expect(u.host).toBe('accounts.google.com'); expect(u.searchParams.get('state')).toBe('google'); expect(u.searchParams.get('scope')).toBe(GSCOPES); expect(GSCOPES).not.toMatch(/modify|send|compose|full|\.readonly.*write/); expect(GSCOPES.split(' ').every((s) => s.endsWith('.readonly'))).toBe(true)
  })
  it('refuses until enabled, connected and fresh', async () => {
    await expect(fetchGmailUnread()).rejects.toMatchObject({ code: 'not-enabled' }); patchGoogle({ enabled: true }); await expect(fetchGmailUnread()).rejects.toMatchObject({ code: 'not-connected' })
    patchGoogle({ token: 't', expiresAt: Date.now() - 1 }); await expect(fetchGmailUnread()).rejects.toMatchObject({ code: 'expired' })
  })
  it('reads unread Gmail metadata only (no bodies), token only to Google', async () => {
    acceptGoogleToken('gt', 3600)
    mock({ '/messages?q=': () => json({ messages: [{ id: 'm1' }, { id: 'm2' }] }), '/messages/m1': () => json({ id: 'm1', internalDate: '1796600000000', payload: { headers: [{ name: 'From', value: 'Ravi <r@x.in>' }, { name: 'Subject', value: 'Lunch?' }] } }), '/messages/m2': () => json({ id: 'm2', payload: { headers: [] } }) })
    const items = await fetchGmailUnread(2); expect(items.map((i) => i.subject)).toEqual(['Lunch?', '(no subject)']); expect(urls.every((u) => u.startsWith('https://gmail.googleapis.com/'))).toBe(true); expect(urls.some((u) => /format=full|raw/.test(u))).toBe(false)
    const r = await handleMessage('any new gmail?', { now: NOW }); expect(r.ok).toBe(true); expect(r.text).toMatch(/Lunch\?/)
  })
  it('reads today’s Google Calendar events in 12-hour time', async () => {
    acceptGoogleToken('gt', 3600)
    mock({ '/calendars/primary/events': () => json({ items: [{ id: 'e1', summary: 'Standup', start: { dateTime: '2026-12-07T09:30:00+05:30' }, end: { dateTime: '2026-12-07T10:00:00+05:30' }, location: 'Room 4' }, { id: 'e2', summary: 'Holiday', start: { date: '2026-12-07' }, end: { date: '2026-12-08' } }] }) })
    expect((await fetchCalendarDay(NOW)).map((e) => [e.title, e.allDay])).toEqual([['Standup', false], ['Holiday', true]])
    const r = await handleMessage('google calendar today', { now: NOW }); expect(r.ok).toBe(true); expect(r.text).toMatch(/2 events/); expect(r.text).toMatch(/\b(AM|PM)\b/i); expect(r.text).toMatch(/All day — Holiday/)
  })
  it('expired / denied / blocked are explained', async () => {
    acceptGoogleToken('gt', 3600); for (const [status, re] of [[401, /expired/i], [403, /refused access/i]] as const) { mock({ '/messages?q=': () => json({}, status) }); const r = await handleMessage('check my gmail', { now: NOW }); expect(r.ok).toBe(false); expect(r.text).toMatch(re) }
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('x')))); const b = await handleMessage('check my gmail', { now: NOW }); expect(b.ok).toBe(false); expect(b.text).toMatch(/could not reach Google/i)
    void loadGoogle
  })
})

describe('routing between plugins', () => {
  it('mail goes to Gmail when you say gmail, Zoho when you say zoho, otherwise to whichever plugin is on', () => {
    expect(route('any new gmail')?.action).toBe('checkGmail'); expect(route('any new zoho mails')?.action).toBe('checkNewMail')
    expect(route('any new mails')?.action).toBe('checkNewMail'); patchGoogle({ enabled: true }); expect(route('any new mails')?.action).toBe('checkGmail'); patchZoho({ enabled: true }); expect(route('any new mails')?.action).toBe('checkNewMail')
  })
  it('does not hijack other requests', () => {
    for (const s of ['play rain songs', 'remind me about the weather report at 5 PM', 'what is on today', 'open my calendar', 'send a mail to Ravi', 'dollar store near me']) expect(route(s), s).toBeNull()
    expect(parseWeather('weather')).toEqual({ city: undefined }); expect(parseWeather('weather in new delhi today')).toEqual({ city: 'New Delhi' }); expect(parseWeather('chennai la weather enna')).toEqual({ city: 'Chennai' })
    expect(parseCalendar('google calendar tomorrow')).toEqual({ day: 'tomorrow' }); expect(parseMail('check my mail')).not.toBeNull()
  })
})
