/** Driving Mode for Bobo. Numbers come from the running journey; when there is none, or no signal, the answer says so. */
import { z } from 'zod'
import { currentPath, go } from '../nav'
import { defineAction, fail, ok } from './types'

const drive = () => import('@/driving/store'), none = z.object({})
export const DRIVING_ACTIONS = [
  defineAction({ name: 'openDrivingMode', group: 'application', risk: 'low', description: 'Open Driving Mode: a car-style dashboard with GPS speed, trip distance, road view and simple music controls.', schema: none,
    async run() { const d = await drive(); if (!d.drivePrefs().enabled) return fail('Driving Mode is switched off in Settings.'); d.startDrive(); return (await go('/drive')) ? ok('Driving Mode is on. Drive safely.') : fail('I couldn’t open Driving Mode.') }, verify: () => currentPath() === '/drive' }),
  defineAction({ name: 'exitDrivingMode', group: 'application', risk: 'low', description: 'End the journey and leave Driving Mode.', schema: none,
    async run() { const d = await drive(), { wayIn } = await import('@/driving/prefs'), s = d.useDrive.getState(), dist = wayIn(s.motion.distance, d.drivePrefs().unit); if (!s.active) return fail('Driving Mode isn’t on.'); d.stopDrive(); if (currentPath() === '/drive') await go('/'); return ok(`Driving Mode is off. You went ${dist}.`) } }),
  defineAction({ name: 'getCurrentSpeed', group: 'application', risk: 'low', description: 'Say the current speed from GPS while Driving Mode is on.', schema: none,
    async run() { const d = await drive(), { inUnit } = await import('@/driving/prefs'), s = d.useDrive.getState(), u = d.drivePrefs().unit; if (!s.active) return fail('Driving Mode isn’t on, so I don’t know your speed.'); return s.motion.speed === null ? fail('There’s no good GPS signal right now, so I can’t tell your speed.') : ok(`About ${Math.round(inUnit(s.motion.speed, u))} ${u === 'mph' ? 'miles' : 'kilometres'} an hour.`) } }),
  defineAction({ name: 'getTripDistance', group: 'application', risk: 'low', description: 'Say how far this journey in Driving Mode has gone.', schema: none,
    async run() { const d = await drive(), s = d.useDrive.getState(), { wayIn } = await import('@/driving/prefs'); if (!s.active) return fail('Driving Mode isn’t on, so there’s no journey to measure.'); return ok(`${wayIn(s.motion.distance, d.drivePrefs().unit)} so far${s.motion.gaps ? ', without the parts that had no signal' : ''}.`) } }),
  defineAction({ name: 'setDrivingLook', group: 'application', risk: 'low', description: 'Switch the Driving Mode dashboard to day, night or automatic.', schema: z.object({ look: z.enum(['day', 'night', 'auto']) }),
    async run(p) { await (await drive()).setLook(p.look); return ok(p.look === 'auto' ? 'The dashboard follows the time of day.' : `${p.look === 'day' ? 'Day' : 'Night'} dashboard.`) } }),
  defineAction({ name: 'startNewJourney', group: 'application', risk: 'normal', description: 'Set the Driving Mode trip distance back to 0.', schema: none,
    async run() { const d = await drive(); if (!d.useDrive.getState().active) return fail('Driving Mode isn’t on.'); d.newJourney(); return ok('New journey, from 0 kilometres.') } }),
]
