/** Every route here is SIMULATED: made-up positions with known speeds, to check the arithmetic. They say nothing about any real phone or car. */
import { describe, expect, it } from 'vitest'
import { angle, compass, createTracker, metres, STALE_MS, type Fix, type Motion } from './motion'

const M = 1 / 111_195                                  // degrees of latitude per metre
/** A simulated drive: `plan` is [seconds, km/h, heading change per second]. */
function route(plan: [number, number, number?][], o: { acc?: number; device?: boolean; noise?: number; t0?: number; heading?: number } = {}): Fix[] {
  let lat = 13, lon = 80, t = o.t0 ?? 1_000_000, h = o.heading ?? 0, n = 0; const out: Fix[] = []
  for (const [secs, kmh, turn = 0] of plan) for (let i = 0; i < secs; i++) {
    const v = kmh / 3.6; h = (h + turn + 360) % 360; lat += Math.cos((h * Math.PI) / 180) * v * M; lon += (Math.sin((h * Math.PI) / 180) * v * M) / Math.cos((lat * Math.PI) / 180); t += 1000; n++
    const w = (o.noise ?? 0) * M
    out.push({ at: t, lat: lat + w * Math.sin(n * 2.3), lon: lon + w * Math.cos(n * 3.1), acc: o.acc ?? 6, speed: o.device === false ? null : v, heading: o.device === false ? null : h })
  }
  return out
}
const drive = (fixes: Fix[], tr = createTracker()) => { let m!: Motion; const all: Motion[] = []; for (const f of fixes) { m = tr.push(f); all.push(m) } return { m, all, tr } }

describe('speed', () => {
  it('standing still is 0, not a flicker of small numbers', () => { const { all } = drive(route([[40, 0]], { noise: 3 })); expect(all.slice(3).every((m) => m.speed === 0)).toBe(true); expect(all.at(-1)!.distance).toBe(0) })
  it('grows and falls with the drive, smoothly', () => {
    const { all } = drive(route([[10, 0], [15, 30], [15, 60], [15, 25], [15, 0]])); const at = (s: number) => all[s - 1].speed!
    expect(at(25)).toBeCloseTo(30, 0); expect(at(40)).toBeCloseTo(60, 0); expect(at(55)).toBeCloseTo(25, 0); expect(at(70)).toBe(0)
    for (let i = 1; i < all.length; i++) if (all[i].speed !== null && all[i - 1].speed !== null) expect(Math.abs(all[i].speed! - all[i - 1].speed!)).toBeLessThan(30)
  })
  it('is worked out from positions when the device gives none, and says so', () => { const { m } = drive(route([[40, 54]], { device: false, noise: 2 })); expect(m.speed!).toBeGreaterThan(48); expect(m.speed!).toBeLessThan(60); expect(m.from).toBe('positions') })
  it('inaccurate fixes give no speed, and are called poor', () => { const { m } = drive(route([[10, 50]], { acc: 120 })); expect(m.speed).toBeNull(); expect(m.signal).toBe('poor'); expect(m.distance).toBe(0) })
  it('an old speed is never shown as the current one', () => { const { m, tr } = drive(route([[20, 50]])); expect(m.speed).not.toBeNull(); const l = tr.look(m.at! + STALE_MS + 1); expect(l.speed).toBeNull(); expect(l.signal).toBe('none') })
  it('nothing heard yet is nothing claimed', () => expect(createTracker().look(5)).toMatchObject({ signal: 'none', speed: null, detection: 'UNKNOWN', distance: 0 }))
  it('one wild jump is ignored; a place that stays is believed, without counting the jump', () => {
    const a = route([[20, 40]]), jump = { ...a.at(-1)!, at: a.at(-1)!.at + 1000, lat: 13.2, speed: 190 }, { m, tr } = drive(a); const d = m.distance
    const j = tr.push(jump); expect(j.speed!).toBeCloseTo(40, 0); expect(j.distance).toBe(d)
    const far = route([[20, 40]], { t0: jump.at }).map((f) => ({ ...f, lat: f.lat + 0.2 })); const { m: e } = drive(far, tr); expect(e.speed!).toBeCloseTo(40, 0); expect(e.distance - d).toBeLessThan(250)
  })
})

describe('trip distance', () => {
  it('matches the simulated way within 3%', () => { const f = route([[300, 60]], { noise: 2 }); expect(drive(f).m.distance / (299 * 60 / 3.6)).toBeGreaterThan(0.97); expect(drive(f).m.distance / (299 * 60 / 3.6)).toBeLessThan(1.03) })
  it('the same fix handed over again adds nothing', () => { const f = route([[60, 60]]); expect(drive(f.flatMap((x) => [x, x, { ...x }])).m.distance).toBeCloseTo(drive(f).m.distance, 6) })
  it('noise while parked does not add up, with or without a device speed', () => { for (const device of [true, false]) expect(drive(route([[600, 0]], { noise: 5, acc: 10, device })).m.distance).toBeLessThan(device ? 1 : 30) })
  it('a long silence is left out and counted as a gap; a short one is bridged', () => {
    const a = route([[60, 60]]), last = a.at(-1)!, shift = (s: number) => route([[60, 60]], { t0: last.at + s * 1000 }).map((f) => ({ ...f, lat: f.lat - 13 + last.lat + s * (60 / 3.6) * M }))
    const long = drive([...a, ...shift(120)]).m, short = drive([...a, ...shift(10)]).m
    expect(long.gaps).toBe(1); expect(long.distance).toBeLessThan(2050); expect(short.gaps).toBe(0); expect(short.distance).toBeGreaterThan(2080)
  })
  it('goes on from a saved journey, and only a new journey sets it to 0', () => { const tr = createTracker({ distance: 5000, gaps: 2 }); const { m } = drive(route([[60, 60]]), tr); expect(m.distance).toBeGreaterThan(5900); expect(m.gaps).toBe(2); expect(tr.newJourney()).toMatchObject({ distance: 0, gaps: 0 }) })
})

describe('direction', () => {
  it('left, right and straight', () => {
    const turnOf = (deg: number) => drive(route([[10, 40], [8, 40, deg]])).m.turn
    expect(turnOf(-10)).toBeLessThan(-0.3); expect(turnOf(10)).toBeGreaterThan(0.3); expect(drive(route([[30, 40]])).m.turn).toBe(0)
    expect(Math.abs(drive(route([[10, 40], [8, 40, 10], [20, 40]])).m.turn)).toBeLessThan(0.05)
  })
  it('crossing north is a small turn, not a spin', () => { expect(angle(350, 10)).toBe(20); expect(angle(10, 350)).toBe(-20); const { all } = drive(route([[10, 40], [10, 40, 3]], { heading: 345 })); expect(all.every((m) => m.turn >= 0 && m.turn < 0.5)).toBe(true) })
  it('noisy headings keep the road still', () => { const f = route([[60, 50]]).map((x, i) => ({ ...x, heading: (360 + (i % 2 ? 4 : -4)) % 360 })); expect(drive(f).all.slice(5).every((m) => Math.abs(m.turn) < 0.2)).toBe(true) })
  it('standing still never turns the road', () => { const f = route([[30, 0]]).map((x, i) => ({ ...x, heading: (i * 97) % 360 })); expect(drive(f).all.every((m) => m.turn === 0)).toBe(true) })
  it('compass points', () => expect([0, 44, 90, 200, 359].map(compass)).toEqual(['N', 'NE', 'E', 'S', 'N']))
})

describe('detection', () => {
  it('parked, walking, driving', () => { expect(drive(route([[30, 0]])).m.detection).toBe('STATIONARY'); expect(drive(route([[40, 5]])).m.detection).toBe('POSSIBLE_MOVEMENT'); const d = drive(route([[40, 45]])).m; expect(d.detection).toBe('LIKELY_DRIVING'); expect(d.confidence).toBeLessThan(1) })
  it('a short burst or a single wild fix is not driving', () => { expect(drive(route([[30, 0], [5, 40]])).m.detection).not.toBe('LIKELY_DRIVING') })
  it('without a usable signal it knows nothing', () => expect(drive(route([[40, 60]], { acc: 300 })).m.detection).toBe('UNKNOWN'))
})
it('distances are right', () => expect(metres({ lat: 13, lon: 80 }, { lat: 13.01, lon: 80 })).toBeCloseTo(1112, 0))
