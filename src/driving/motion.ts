/**
 * Everything Driving Mode knows about movement, worked out from the phone's location fixes and nothing else. Pure, so it can be tested with
 * recorded or simulated routes. It never guesses: without a recent, accurate fix the speed is null, and the dashboard shows "--".
 * The speed is the phone's estimate over the ground, not the car's own; the heading is the direction of travel, not the steering wheel.
 */
export interface Fix { /** ms */ at: number; lat: number; lon: number; /** metres, 68% */ acc: number; /** m/s as the device reports it, or null */ speed: number | null; /** degrees from north, or null */ heading: number | null }
export type Signal = 'none' | 'poor' | 'good'
export type Detection = 'UNKNOWN' | 'STATIONARY' | 'POSSIBLE_MOVEMENT' | 'LIKELY_DRIVING'
export interface Motion {
  signal: Signal; accuracy: number | null; /** km/h, or null when it isn't known right now */ speed: number | null; /** whether the device measured the speed, or it was worked out from two positions */ from: 'device' | 'positions' | null
  /** smoothed degrees */ heading: number | null; /** how hard the direction of travel is changing: -1 left … 1 right */ turn: number; /** 0…1, how far that change can be trusted: good fixes, at a speed where a direction means something */ sure: number
  /** metres of this journey */ distance: number; /** stretches that are missing from the distance because there was no signal */ gaps: number
  detection: Detection; /** 0…1 */ confidence: number; /** when the last usable fix came */ at: number | null
}

/** Worse than this and a fix says nothing useful about speed or distance. */
export const GOOD_ACC = 35
/** With no usable fix for this long, the last speed is history. */
export const STALE_MS = 6000
/** Longer without a fix than this, and the way in between is unknown: it is left out rather than drawn as a straight line. */
export const GAP_MS = 30_000
const FASTEST = 70            // m/s, 252 km/h: nothing this app rides in goes faster
const HARDEST = 12            // m/s², harder than any road car brakes
const STILL = 0.7             // m/s, 2.5 km/h: position noise while standing
export const KMH = 3.6

const rad = Math.PI / 180
export function metres(a: Pick<Fix, 'lat' | 'lon'>, b: Pick<Fix, 'lat' | 'lon'>): number {
  const x = Math.sin(((b.lat - a.lat) * rad) / 2), y = Math.sin(((b.lon - a.lon) * rad) / 2)
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(x * x + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * y * y)))
}
export function bearing(a: Pick<Fix, 'lat' | 'lon'>, b: Pick<Fix, 'lat' | 'lon'>): number {
  const d = (b.lon - a.lon) * rad, y = Math.sin(d) * Math.cos(b.lat * rad), x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(d)
  return (Math.atan2(y, x) / rad + 360) % 360
}
/** The short way round from one direction to another: -180…180. */
export const angle = (from: number, to: number) => ((to - from + 540) % 360) - 180
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
export const compass = (h: number) => POINTS[Math.round(((h % 360) + 360) % 360 / 45) % 8]

const valid = (f: Fix) => [f.at, f.lat, f.lon, f.acc].every(Number.isFinite) && Math.abs(f.lat) <= 90 && Math.abs(f.lon) <= 180 && f.acc >= 0

/** What the person may choose about it; read afresh at every fix. */
export interface TrackerOptions { useHeading: boolean; estimateSpeed: boolean; /** km/h that counts as car-like */ fast: number; /** ms it has to last */ hold: number; /** km/h below which movement is taken for walking */ walk: number; /** seconds over which the direction is smoothed */ soft: number }
export const USUAL: TrackerOptions = { useHeading: true, estimateSpeed: true, fast: 22, hold: 12_000, walk: 4, soft: 1.6 }
export interface Tracker { push(f: Fix): Motion; /** Call about once a second: what was true a moment ago may not be any more. */ look(now: number): Motion; newJourney(): Motion }
export function createTracker(start: { distance?: number; gaps?: number } = {}, choices: () => TrackerOptions = () => USUAL): Tracker {
  let last: Fix | null = null                         // the last usable fix
  let anchor: Fix | null = null                       // where the counted distance ends
  let recent: Fix[] = []                              // for working out a speed when the device gives none
  let speed: number | null = null, from: Motion['from'] = null, heading: number | null = null, rate = 0, turnAt = 0
  let own = false                                      // the direction comes from the device itself
  let distance = start.distance ?? 0, gaps = start.gaps ?? 0, acc: number | null = null, heard = 0, odd = 0
  let seen: { at: number; v: number }[] = []

  const detect = (now: number): [Detection, number] => {
    const o = choices(); seen = seen.filter((s) => now - s.at <= o.hold + 18_000); if (speed === null || seen.length < 4) return ['UNKNOWN', 0]
    const v = seen.map((s) => s.v).sort((a, b) => a - b), mid = v[v.length >> 1], fast = seen.filter((s) => s.v >= o.fast), long = fast.length ? fast[fast.length - 1].at - fast[0].at : 0
    // held for a while at a speed people don't walk at; a fast cyclist looks the same, which is why it only ever suggests
    if (mid >= o.fast && long >= o.hold && fast.length >= 5) return ['LIKELY_DRIVING', Math.min(0.95, 0.55 + (mid - o.fast) / 100 + long / 120_000)]
    if (mid >= o.walk) return ['POSSIBLE_MOVEMENT', Math.min(0.5, mid / 60)]
    return ['STATIONARY', v[v.length - 1] < 4 ? 0.8 : 0.4]
  }
  const state = (now: number): Motion => {
    if (!last || now - last.at > STALE_MS) { speed = null; from = null }
    if (now - turnAt > 2500) rate *= 0.6
    const [detection, confidence] = detect(now), live = heard > 0 && now - heard <= STALE_MS
    return { signal: !live ? 'none' : speed === null ? 'poor' : 'good', accuracy: live ? acc : null, speed, from, heading, turn: speed === null || speed < 5 ? 0 : Math.max(-1, Math.min(1, Math.abs(rate) < 1.2 ? 0 : rate / 14)), distance, gaps, detection, confidence, at: last?.at ?? null,
      sure: speed === null || heading === null || acc === null ? 0 : Math.min(1, speed / 12) * Math.max(0, 1 - acc / (GOOD_ACC * 1.6)) * (own ? 1 : 0.8) }
  }

  return {
    look: state,
    newJourney() { distance = 0; gaps = 0; anchor = last; return state(last?.at ?? 0) },
    push(f) {
      const o = choices()
      if (!valid(f) || (last && f.at <= last.at)) return state(last?.at ?? 0)             // broken, out of order, or the same fix handed over twice
      heard = f.at; acc = f.acc
      if (f.acc > GOOD_ACC) return state(f.at)
      const dt = last ? (f.at - last.at) / 1000 : 0, cut = !last || dt * 1000 > GAP_MS
      if (cut) { recent = []; if (anchor && last) gaps++; anchor = f; heading = null; rate = 0 }

      // ---- speed: the device's own measurement if it has one, else the way covered over the last few seconds
      let v: number | null = null, how: Motion['from'] = null
      if (f.speed !== null && Number.isFinite(f.speed) && f.speed >= 0) { v = f.speed; how = 'device' }
      else if (o.estimateSpeed) {
        // the shortest stretch that is clearly longer than the noise; failing that, the longest one there is
        const span = recent.filter((r) => f.at - r.at <= 10_000 && f.at - r.at >= 2000), blur = (r: Fix) => Math.max(5, (r.acc + f.acc) * 0.7)
        const old = [...span].reverse().find((r) => metres(r, f) > blur(r) * 2) ?? span[0]
        if (old) { const d = metres(old, f); v = d < blur(old) ? 0 : d / ((f.at - old.at) / 1000); how = 'positions' }
      }
      // ---- a jump no car can make: ignored, unless the new place keeps being confirmed
      const hop = last && !cut ? Math.max(0, metres(last, f) - last.acc - f.acc) / dt : 0, was = speed === null ? null : speed / KMH
      const wild = (v !== null && v > FASTEST) || hop > FASTEST || (v !== null && was !== null && !cut && Math.abs(v - was) > 4 + HARDEST * dt)
      if (wild && ++odd < 4) return state(f.at)
      if (wild) { recent = []; anchor = f; gaps++; last = f; odd = 0; heading = null; rate = 0; speed = v !== null && v <= FASTEST && how === 'device' ? v * KMH : null; from = speed === null ? null : how; recent.push(f); return state(f.at) }
      odd = 0

      if (v !== null) {
        if (v < STILL) v = 0
        const s = speed === null || cut ? v * KMH : speed + (v * KMH - speed) * (1 - Math.exp(-dt / (how === 'device' ? 0.9 : 1.8)))
        speed = s < 1.5 && v === 0 ? 0 : s; from = how; seen.push({ at: f.at, v: v * KMH })
      }

      // ---- distance: counted from the last counted place, once it is further away than the noise
      if (anchor && !cut) {
        const d = metres(anchor, f), noise = Math.max(8, (anchor.acc + f.acc) * (how === 'device' ? 0.5 : 0.8)), standing = v === 0, told = o.useHeading && f.heading !== null && Number.isFinite(f.heading)
        if (d > noise) {
          const way = bearing(anchor, f)
          if (!standing) {
            distance += d
            if (!told) { own = false; steer(way, f.at) }
          }
          anchor = f                                                                   // drift while standing is dropped, not saved up
        }
      }
      if (o.useHeading && f.heading !== null && Number.isFinite(f.heading) && (v ?? 0) > 1.9) { own = true; steer(f.heading, f.at) }
      last = f; recent.push(f); recent = recent.filter((r) => f.at - r.at <= 12_000)
      return state(f.at)
    },
  }
  /** Follows the direction of travel softly, and measures how quickly it changes. */
  function steer(to: number, at: number) {
    if (heading === null) { heading = to; turnAt = at; rate = 0; return }
    const dt = Math.max(0.3, (at - turnAt) / 1000), k = 1 - Math.exp(-dt / choices().soft), by = angle(heading, to) * k
    heading = (heading + by + 360) % 360; rate += (by / dt - rate) * (1 - Math.exp(-dt / 1.2)); turnAt = at
  }
}
