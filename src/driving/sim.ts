/** A made-up drive, for development and tests only: it produces location fixes, which go through the very same tracker as real ones. Never part of the live app. */
import type { Fix } from './motion'

export interface SimCase { id: string; label: string; /** km/h to reach */ v: number; /** degrees a second, right is positive */ rate: number; /** km/h gained a second */ by?: number; lost?: boolean }
export const SIM_CASES: SimCase[] = [
  { id: 'stationary', label: 'Stationary', v: 0, rate: 0, by: 20 }, { id: 'straight', label: 'Straight', v: 60, rate: 0 },
  { id: 'left', label: 'Gentle left', v: 50, rate: -5 }, { id: 'hard-left', label: 'Strong left', v: 35, rate: -16 }, { id: 'right', label: 'Gentle right', v: 50, rate: 5 }, { id: 'hard-right', label: 'Strong right', v: 35, rate: 16 },
  { id: 'faster', label: 'Speeding up', v: 110, rate: 0, by: 6 }, { id: 'slower', label: 'Slowing down', v: 15, rate: 0, by: 6 }, { id: 'lost', label: 'No GPS', v: 0, rate: 0, lost: true },
]
export function createSim(at = 0) {
  let v = 0, heading = 30, lat = 11, lon = 78, t = at
  return {
    /** One second further. Null when the signal is lost. */
    next(c: SimCase): Fix | null {
      t += 1000; if (c.lost) { v = 0; return null }
      const by = c.by ?? 14; v += Math.max(-by, Math.min(by, c.v - v)); heading = (heading + (v > 2 ? c.rate : 0) + 360) % 360
      const d = v / 3.6, a = (heading * Math.PI) / 180; lat += (d * Math.cos(a)) / 111_195; lon += (d * Math.sin(a)) / (111_195 * Math.cos((lat * Math.PI) / 180))
      return { at: t, lat, lon, acc: 6, speed: v / 3.6, heading: v > 2 ? heading : null }
    },
  }
}
