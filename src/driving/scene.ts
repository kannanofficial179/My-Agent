/**
 * The one simulated driving state behind the steering wheel, the road and the car. It is read from the measured motion once per frame, smoothed
 * here, and handed to all three, so they can never disagree. It is a picture of the direction of travel, not of the real steering wheel.
 */
import type { Motion } from './motion'
import type { DrivePrefs } from './prefs'

export type Input = Pick<Motion, 'speed' | 'turn' | 'sure' | 'signal'>
export interface SceneState {
  /** km/h, smoothed; 0 without a reliable speed */ v: number
  /** -1 hard left … 0 straight … 1 hard right */ steer: number
  /** metres the road has rolled */ roll: number
  /** metres the car sits from the middle of its lane */ lane: number
  /** degrees the view has turned, for what is far away */ yaw: number
  /** 0…1, how far the change of direction can be trusted */ sure: number
  moving: boolean; /** there is a reliable speed to go by */ live: boolean
}
/** Degrees the drawn wheel turns at full steer. */
export const WHEEL_TURN = 105
export const wheelAngle = (steer: number) => steer * WHEEL_TURN
const RESPONSE = { low: 0.6, normal: 1, high: 1.5 }, SETTLE = { low: 0.4, normal: 0.75, high: 1.4 }, PACE = { low: 0.6, normal: 1, high: 1.4 }

/** What the measured motion asks for: nothing at all unless it is moving, has a good signal and the change of direction can be trusted. */
export function wanted(m: Input, p: Pick<DrivePrefs, 'response'>): { v: number; steer: number; live: boolean } {
  const live = m.signal === 'good' && m.speed !== null, v = live ? Math.min(m.speed!, 180) : 0
  return { v, live, steer: live && v >= 5 && m.sure >= 0.3 ? Math.max(-1, Math.min(1, m.turn * RESPONSE[p.response])) : 0 }
}
export const REST: SceneState = { v: 0, steer: 0, roll: 0, lane: 0, yaw: 0, sure: 0, moving: false, live: false }
/** One step of `dt` seconds towards what is wanted. Pure, so the same routes can be tested without a screen. */
export function step(s: SceneState, m: Input, p: Pick<DrivePrefs, 'response' | 'smoothing' | 'roadPace' | 'road'>, dt: number, calm = false): SceneState {
  const w = wanted(m, p), ease = (from: number, to: number, secs: number) => from + (to - from) * (1 - Math.exp(-dt / secs))
  let v = ease(s.v, w.v, w.v > s.v ? 0.8 : 0.5), steer = ease(s.steer, w.steer, SETTLE[p.smoothing])
  if (!w.v && v < 0.8) v = 0
  if (Math.abs(w.steer - steer) < 0.0015) steer = w.steer
  // the car leans a little towards the inside of the bend, later than the wheel turns
  let lane = ease(s.lane, steer * 0.3, 0.9); if (Math.abs(lane) < 0.0008 && !steer) lane = 0
  return { v, steer, lane, live: w.live, sure: m.sure, moving: v > 0, roll: p.road ? s.roll + (v / 3.6) * dt * PACE[p.roadPace] * (calm ? 0.5 : 1) : s.roll, yaw: s.yaw + steer * (v > 0 ? 9 : 0) * dt }
}

export interface Scene { state(): SceneState; /** Called with every frame that changed something, and once now. */ on(fn: (s: SceneState) => void): () => void; /** The motion changed: go on drawing until everything has settled. */ wake(): void; stop(): void }
/** One frame loop for the whole cockpit. It sleeps as soon as nothing moves, and while the page is hidden. */
export function createScene(read: () => Input, prefs: () => DrivePrefs, calm: () => boolean): Scene {
  let s = REST, raf = 0, last = 0, dead = false; const fns = new Set<(s: SceneState) => void>()
  const frame = (now: number) => {
    raf = 0; if (dead || document.hidden) { last = 0; return }
    const dt = Math.min(0.06, last ? (now - last) / 1000 : 0.016), was = s; last = now
    s = step(s, read(), prefs(), dt, calm()); fns.forEach((f) => f(s))
    if (s.v || s.steer !== was.steer || s.lane !== was.lane || wanted(read(), prefs()).v) wake(); else last = 0
  }
  const wake = () => { if (!raf && !dead && !document.hidden) raf = requestAnimationFrame(frame) }
  document.addEventListener('visibilitychange', wake)
  return { state: () => s, wake, on(fn) { fns.add(fn); fn(s); return () => { fns.delete(fn) } }, stop() { dead = true; cancelAnimationFrame(raf); fns.clear(); document.removeEventListener('visibilitychange', wake) } }
}
