import { z } from 'zod'
import { PluginError, convertCurrency as convert, fetchWeather } from '@/plugins/keyless'
import { GoogleError, fetchCalendarDay, fetchGmailUnread } from '@/plugins/google'
import { defineAction, fail, ok } from './types'
import { cut } from './util'

const t12 = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })
const err = (e: unknown, fallback: string) => (e instanceof PluginError || e instanceof GoogleError ? fail(e.message, { data: { code: e.code } }) : fail(fallback))

export const getWeather = defineAction({
  name: 'getWeather', group: 'application', risk: 'low', description: 'Current weather and tomorrow’s outlook for a city (Weather plugin, Open-Meteo).', schema: z.object({ city: z.string().min(1).max(60).optional() }),
  async run(p) {
    try {
      const w = await fetchWeather(p.city)
      const lines = [`Now: ${w.now.temp}°C, ${w.now.text} (feels ${w.now.feels}°C, humidity ${w.now.humidity}%, wind ${w.now.wind} km/h)`, `Today: ${w.today.min}–${w.today.max}°C, ${w.today.rain}% chance of rain`, `Tomorrow: ${w.tomorrow.min}–${w.tomorrow.max}°C, ${w.tomorrow.text}, ${w.tomorrow.rain}% rain`]
      return ok(`Weather in ${w.place}: ${w.now.temp}°C and ${w.now.text}. Today ${w.today.min}–${w.today.max}°C with ${w.today.rain}% chance of rain; tomorrow ${w.tomorrow.min}–${w.tomorrow.max}°C, ${w.tomorrow.text}.`, { data: { place: w.place, temp: w.now.temp }, card: { kind: 'weather', title: w.place, lines, tone: 'info' } })
    } catch (e) { return err(e, 'I couldn’t get the weather right now.') }
  },
})
export const convertCurrency = defineAction({
  name: 'convertCurrency', group: 'application', risk: 'low', description: 'Convert money between currencies at the latest published rate (Currency plugin, Frankfurter / ECB).',
  schema: z.object({ amount: z.number().positive().max(1e12).default(1), from: z.string().length(3), to: z.string().length(3) }),
  async run(p) {
    try {
      const r = await convert(p.amount, p.from.toUpperCase(), p.to.toUpperCase()); const f = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
      return ok(`${f(r.amount)} ${r.from} = ${f(r.value)} ${r.to}${r.date ? ` (rate of ${r.date}; reference rates, not a bank quote)` : ''}.`, { data: r })
    } catch (e) { return err(e, 'I couldn’t get the exchange rate right now.') }
  },
})
export const checkGmail = defineAction({
  name: 'checkGmail', group: 'application', risk: 'low', description: 'Read your newest unread Gmail messages (Google plugin, read-only).', schema: z.object({ limit: z.number().int().min(1).max(10).default(5) }),
  async run(p) {
    try {
      const items = await fetchGmailUnread(p.limit); if (!items.length) return ok('No unread mail in your Gmail inbox.', { data: { count: 0 } })
      const lines = items.map((m) => `${cut(m.from.replace(/<.*>/, '').replace(/"/g, '').trim() || m.from, 28)} — ${cut(m.subject, 60)}`)
      return ok(`You have unread Gmail. Latest ${items.length}:\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`, { data: { count: items.length }, card: { kind: 'mail', title: `${items.length} unread`, lines, link: '/settings', tone: 'info' } })
    } catch (e) { return err(e, 'I couldn’t read your Gmail right now.') }
  },
})
export const checkGoogleCalendar = defineAction({
  name: 'checkGoogleCalendar', group: 'application', risk: 'low', description: 'Read your Google Calendar events for today or tomorrow (Google plugin, read-only).', schema: z.object({ day: z.enum(['today', 'tomorrow']).default('today') }),
  async run(p) {
    try {
      const d = new Date(); if (p.day === 'tomorrow') d.setDate(d.getDate() + 1)
      const ev = await fetchCalendarDay(d); if (!ev.length) return ok(`Nothing on your Google Calendar ${p.day}.`, { data: { count: 0 } })
      const lines = ev.map((e) => `${e.allDay ? 'All day' : t12(e.start)} — ${cut(e.title, 50)}${e.where ? ` @ ${cut(e.where, 24)}` : ''}`)
      return ok(`Google Calendar ${p.day}: ${ev.length} event${ev.length === 1 ? '' : 's'}.\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`, { data: { count: ev.length }, card: { kind: 'calendar', title: `Google Calendar · ${p.day}`, lines, tone: 'info' } })
    } catch (e) { return err(e, 'I couldn’t read your Google Calendar right now.') }
  },
})
export const PLUGIN_ACTIONS_2 = [getWeather, convertCurrency, checkGmail, checkGoogleCalendar]
