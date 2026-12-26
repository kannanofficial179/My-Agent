import { useEffect, useState } from 'react'
import { createTracker, type Motion } from '../motion'

/** Demo figures for previews: never the real speed, and always labelled where they are shown. */
export function useDemo(on: boolean): Motion {
  const [m, setM] = useState<Motion>(() => ({ ...createTracker().look(0), signal: 'good', accuracy: 6, speed: 64, heading: 45, distance: 12_400, sure: 1 }))
  useEffect(() => { if (!on) return; let n = 0; const t = setInterval(() => { n++; const turn = [0, -0.45, -0.45, 0, 0, 0.45, 0.45, 0][n % 8]; setM((x) => ({ ...x, turn, speed: 64 + 18 * Math.sin(n / 3), heading: ((x.heading ?? 0) + turn * 14 + 360) % 360 })) }, 1500); return () => clearInterval(t) }, [on])
  return m
}
