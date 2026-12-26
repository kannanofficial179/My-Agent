/** The shared driving state and the preferences, with SIMULATED motion and routes. Nothing here is a real drive. */
import { describe, expect, it } from 'vitest'
import { createTracker, type Motion } from './motion'
import { cleanPrefs, DRIVE, inForce, inUnit, isNight, lasted, trackerOptions, wayIn } from './prefs'
import { REST, step, wanted, wheelAngle, type Input, type SceneState } from './scene'
import { createSim, SIM_CASES } from './sim'

const go = (m: Partial<Input>, secs = 6, from: SceneState = REST, p = DRIVE) => { let s = from; for (let i = 0; i < secs * 60; i++) s = step(s, { speed: 50, turn: 0, sure: 0.9, signal: 'good', ...m }, p, 1 / 60); return s }
/** A made-up drive through the real tracker, one fix a second. */
const drive = (id: string, secs: number) => { const t = createTracker(), sim = createSim(), k = SIM_CASES.find((c) => c.id === id)!; let m: Motion = t.look(0), s = REST; for (let i = 0; i < secs; i++) { const f = sim.next(k); m = f ? t.push(f) : t.look((i + 1) * 1000); for (let j = 0; j < 60; j++) s = step(s, m, DRIVE, 1 / 60) } return { m, s } }

describe('one state for wheel, road and car', () => {
  it('turns everything the same way, and back to the middle', () => {
    const l = go({ turn: -0.8 }), r = go({ turn: 0.8 })
    expect(l.steer).toBeCloseTo(-0.8, 1); expect(l.lane).toBeLessThan(-0.1); expect(l.yaw).toBeLessThan(0); expect(wheelAngle(l.steer)).toBeLessThan(-70)
    expect(r.steer).toBeCloseTo(0.8, 1); expect(r.lane).toBeGreaterThan(0.1)
    const back = go({ turn: 0 }, 12, l); expect(back.steer).toBe(0); expect(back.lane).toBe(0)
  })
  it('never jumps', () => { let s = go({ turn: -1 }); for (let i = 0; i < 300; i++) { const n = step(s, { speed: 50, turn: 1, sure: 1, signal: 'good' }, DRIVE, 1 / 60); expect(Math.abs(wheelAngle(n.steer) - wheelAngle(s.steer))).toBeLessThan(6); s = n } })
  it('stays centred and still without a speed, a signal or a direction to trust', () => {
    for (const m of [{ speed: null }, { signal: 'none' as const }, { signal: 'poor' as const }, { speed: 0 }]) { const s = go({ turn: 1, ...m }); expect(s.steer).toBe(0); expect(s.roll).toBe(0) }
    expect(wanted({ speed: 40, turn: 1, sure: 0.1, signal: 'good' }, DRIVE).steer).toBe(0)
  })
  it('rolls faster with speed, slows down, and stops', () => {
    const slow = go({ speed: 20 }).roll, fast = go({ speed: 100 }).roll; expect(fast).toBeGreaterThan(slow * 3)
    const stopped = go({ speed: 0 }, 5, go({ speed: 100 })); expect(stopped.moving).toBe(false); expect(go({ speed: 0 }, 3, stopped).roll).toBe(stopped.roll)
    expect(go({}, 6, REST, { ...DRIVE, road: false }).roll).toBe(0)
  })
  it('follows the sensitivity setting', () => { expect(go({ turn: 0.3 }, 6, REST, { ...DRIVE, response: 'high' }).steer).toBeGreaterThan(go({ turn: 0.3 }, 6, REST, { ...DRIVE, response: 'low' }).steer * 2) })
  it('simulated routes through the real tracker: gentle is less than strong, left is not right, lost is nothing', () => {
    const [st, l, hl, r, hr, lost, stand] = ['straight', 'left', 'hard-left', 'right', 'hard-right', 'lost', 'stationary'].map((x) => drive(x, 14).s)
    expect(st.steer).toBe(0); expect(l.steer).toBeLessThan(-0.15); expect(hl.steer).toBeLessThan(l.steer * 1.8); expect(r.steer).toBeCloseTo(-l.steer, 1); expect(hr.steer).toBeCloseTo(-hl.steer, 1); expect(lost).toMatchObject({ steer: 0, roll: 0 }); expect(stand).toMatchObject({ steer: 0, roll: 0 })
  })
})

describe('preferences', () => {
  it('replaces anything damaged or out of range with the default', () => {
    expect(cleanPrefs(null)).toEqual(DRIVE)
    expect(cleanPrefs({ theme: 'pink', hold: 9999, brightness: 'x', dayFrom: '25:00', unit: 'mph', profile: 'racing', enabled: false, profiles: { night: { mood: 'relax', extra: 1 } } })).toEqual({ ...DRIVE, hold: 120, unit: 'mph', enabled: false, profiles: { ...DRIVE.profiles, night: { ...DRIVE.profiles.night, mood: 'relax' } } })
  })
  it('starts safe: suggests only, plays nothing, keeps no history', () => { expect(DRIVE).toMatchObject({ activation: 'suggest', resume: false, history: false, ask: true, quiet: true }) })
  it('a profile lays its choices over the main ones, and only while in use', () => { const p = { ...DRIVE, theme: 'day' as const, playlist: 'a' }; expect(inForce(p)).toBe(p); expect(inForce({ ...p, profile: 'night' })).toMatchObject({ theme: 'night', mood: 'melody', playlist: '', ambienceLevel: 'low' }); expect(inForce({ ...p, profile: 'long' })).toMatchObject({ theme: 'day', playlist: 'a' }) })
  it('day and night at the chosen times, also across midnight, and like the device', () => {
    const at = (h: number, m = 0) => new Date(2026, 0, 1, h, m), p = { theme: 'auto' as const, dayFrom: '07:00', nightFrom: '20:30' }
    expect([6, 7, 20, 21].map((h) => isNight(p, at(h), false))).toEqual([true, false, false, true]); expect(isNight(p, at(20, 30), false)).toBe(true)
    expect(isNight({ ...p, dayFrom: '20:00', nightFrom: '06:00' }, at(23), false)).toBe(false); expect(isNight({ ...p, theme: 'system' }, at(12), true)).toBe(true); expect(isNight({ ...p, theme: 'day' }, at(23), true)).toBe(false)
  })
  it('the wide cockpit: automatic at first, damaged choices fall back', () => {
    expect(DRIVE).toMatchObject({ layout: 'auto', wideStyle: 'full', widePanel: true, wideBar: true }); expect(cleanPrefs({ layout: 'sideways', wideStyle: 'music', dialSize: 'huge', helmSize: 'high', wideMotion: 'low' })).toEqual({ ...DRIVE, wideStyle: 'music', helmSize: 'high', wideMotion: 'low' })
    expect([0, 59_000, 4 * 60_000, 65 * 60_000, -5].map(lasted)).toEqual(['0 min', '0 min', '4 min', '1 h 05', '0 min'])
  })
  it('miles', () => { expect(Math.round(inUnit(100, 'mph'))).toBe(62); expect(wayIn(1609.344, 'mph')).toBe('1.00 mi'); expect(wayIn(12_340, 'kmh')).toBe('12.3 km') })
  it('sensitivity, duration and walking change what is noticed (simulated speeds)', () => {
    const at = (v: number, secs: number, p: Partial<typeof DRIVE>) => { const t = createTracker({}, () => trackerOptions({ ...DRIVE, ...p })), sim = createSim(); let m = t.look(0); for (let i = 0; i < secs; i++) m = t.push(sim.next({ id: '', label: '', v, rate: 0 })!); return m.detection }
    expect(at(26, 40, { sensitivity: 'normal' })).toBe('LIKELY_DRIVING'); expect(at(26, 40, { sensitivity: 'low' })).toBe('POSSIBLE_MOVEMENT'); expect(at(18, 40, { sensitivity: 'high' })).toBe('LIKELY_DRIVING')
    expect(at(60, 30, { hold: 60 })).toBe('POSSIBLE_MOVEMENT'); expect(at(60, 75, { hold: 60 })).toBe('LIKELY_DRIVING')
    expect(at(5.5, 40, { ignoreWalking: true })).toBe('STATIONARY'); expect(at(5.5, 40, { ignoreWalking: false })).toBe('POSSIBLE_MOVEMENT')
  })
})
