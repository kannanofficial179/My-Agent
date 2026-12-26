import { useEffect, useRef } from 'react'
import type { DrivePrefs } from '../prefs'
import type { Scene, SceneState } from '../scene'

/** The wide cockpit's view of the same road: a higher sky, and the car's own lane lit. */
export interface Wide { /** how large the car is, 1 = usual */ size: number; /** height of the vehicle's picture for a width of 1 */ tall: number; /** strength of the lane lights */ rich: number }
export type Mood = 'lively' | 'gentle' | 'soft' | 'still' | null
/** The size of things, in metres. */
const CAR = 1.92, LANE = 3.5, EDGE = 5.4, RAIL = 6.9, NEAR = 6.4, FAR = 190, DASH = 3, EVERY = 9, POSTS = 9
/** What makes one road different from another. Colours are [day, night]. */
interface Env { dark?: boolean; sky: number; glow?: string; ground?: [string, string]; tar?: [string, string]; hills: number; hill?: [string, string]; rail: boolean; city?: boolean; plain?: boolean; wet?: boolean; fog?: string; sun?: boolean }
const ENV: Record<DrivePrefs['env'], Env> = {
  highway: { sky: 0.13, hills: 0.62, rail: true }, nightway: { dark: true, sky: 0.15, hills: 0.5, rail: true }, minimal: { sky: 0.1, hills: 0, rail: false, plain: true },
  city: { sky: 0.24, hills: 0, rail: false, city: true, ground: ['#1b2436', '#0b0f18'] },
  mountain: { sky: 0.29, hills: 1.5, hill: ['#22324c', '#0d1523'], glow: '120 160 214', rail: true, ground: ['#1c2a2c', '#0a1113'], fog: '74 98 134' },
  sunset: { sky: 0.24, hills: 0.8, hill: ['#3a2440', '#1c1222'], rail: true, glow: '255 138 70', fog: '196 92 78', ground: ['#33222e', '#150e15'], tar: ['#352f3e', '#17141c'], sun: true },
  rain: { sky: 0.15, hills: 0.5, hill: ['#273142', '#0e131c'], rail: true, wet: true, glow: '130 150 180', fog: '76 92 116', tar: ['#29313f', '#12161e'] },
}
/** Buildings of the city: x beside the road, height, width, length of the row, and which windows are lit. Always the same ones. */
const HOUSES = Array.from({ length: 14 }, (_, i) => { const r = (n: number) => { const x = Math.sin(i * 91.7 + n * 47.3) * 9157.3; return x - Math.floor(x) }; return { side: i % 2 ? 1 : -1, z: (i >> 1) * 20 + r(5) * 5, h: 9 + r(1) * 20, deep: 11 + r(2) * 6, back: 10.5 + r(3) * 3, seed: r(4) } })
const DEPTH = { low: 0.72, normal: 1, high: 1.4 }
/** Specks of the surface: fixed places on a stretch of road that repeats. Always the same ones. */
const SPECKS = Array.from({ length: 260 }, (_, i) => { const r = (n: number) => { const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return x - Math.floor(x) }; return { x: (r(1) * 2 - 1) * EDGE, z: r(2) * 36, light: r(3) > 0.5, w: 0.012 + r(4) * 0.03 } })
const HILLS = Array.from({ length: 73 }, (_, i) => { const a = (i / 72) * Math.PI * 2; return 0.5 + 0.26 * Math.sin(a * 3 + 0.7) + 0.16 * Math.sin(a * 7 + 2) + 0.08 * Math.sin(a * 13) })

/**
 * The road and the car on it, in one perspective: every line is a place in metres, seen by a camera behind the car. It rolls at the measured speed
 * and bends with the direction of travel, both from the shared scene; without a reliable speed it stands still.
 */
export function Road({ scene, night, mood, p, wide: cockpit, children }: { scene: Scene; night: boolean; mood: Mood; p: DrivePrefs; wide?: Wide; children: React.ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null), car = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const c = ref.current, g = c?.getContext('2d'); if (!c || !g) return
    const tint = getComputedStyle(c), hue = tint.getPropertyValue('--d-hue-rgb').trim() || '60 123 255', rgba = (a: number, rgb = hue) => `rgb(${rgb} / ${Math.max(0, Math.min(1, a))})`
    const lit = { calm: 0.6, normal: 1, vivid: 1.45 }[p.glow], k = night || ENV[p.env].dark ? 0.62 : 1, loud = { low: 0.5, normal: 1, high: 1.7 }[p.ambienceLevel]
    const e = ENV[p.env], stage = !!cockpit && p.env === 'highway'      // the cockpit's own road: nothing but the lit lane in the dark
    const draw = (s: SceneState) => {
      const dim = night || !!e.dark
      const dpr = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight; if (!W || !H) return
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr) }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H)
      // the camera: the car is as wide as asked, stands near the lower edge, and the horizon is near the top
      const hz = cockpit ? H * 0.42 : H * e.sky, foot = H * (cockpit ? 0.84 : 0.93), floor = cockpit ? H * 0.5 : hz, air = cockpit ? Math.min(hz, H * e.sky * 1.1) : hz
      const wide = cockpit ? Math.max(60, Math.min(W * 0.46, 350 * cockpit.size, H * 0.42 * cockpit.size, (foot - H * 0.47) / (1.06 * cockpit.tall))) : Math.min(W * 0.5, H * 0.86, 330), scale = wide / CAR, f = scale * NEAR, up = (foot - hz) / scale, mid = W / 2
      const bend = s.steer * 0.0042 * DEPTH[p.depth], zNear = (f * up) / (H * 1.02 - hz)
      const at = (x: number, z: number, y = 0): [number, number] => { const q = f / z, far = Math.max(0, z - NEAR); return [mid + q * (x + (bend * far * far) / 2), hz + q * (up - y)] }
      const steps = Array.from({ length: 34 }, (_, i) => zNear * (FAR / zNear) ** (i / 33))
      const band = (a: number, b: number, ya = 0, yb = 0) => { g.beginPath(); steps.forEach((z, i) => { const [x, y] = at(a, z, ya); if (i) g.lineTo(x, y); else g.moveTo(x, y) }); for (let i = steps.length - 1; i >= 0; i--) { const [x, y] = at(b, steps[i], yb); g.lineTo(x, y) } g.closePath() }
      const down = (...st: [number, string][]) => { const l = g.createLinearGradient(0, hz, 0, H); st.forEach(([o, col]) => l.addColorStop(o, col)); return l }
      const beat = p.ambience && mood && s.v > 0 && !p.still ? { lively: 0.5 * Math.sin(s.roll * 0.16), gentle: 0.3 * Math.sin(s.roll * 0.07), soft: 0.18 * Math.sin(s.roll * 0.035), still: 0 }[mood] * loud : 0

      const ground = () => { const el = car.current; if (el) { const turn = s.steer; el.style.width = `${wide * 1.06}px`; el.style.transform = `translate3d(calc(-50% + ${(s.lane * scale).toFixed(2)}px), ${(foot - H).toFixed(1)}px, 0) perspective(900px) rotateY(${(-turn * 22).toFixed(2)}deg) rotate(${(-turn * 1.1).toFixed(2)}deg)`; el.dataset.shift = s.lane.toFixed(3) } c.dataset.roll = s.roll.toFixed(2); c.dataset.bend = s.steer.toFixed(3) }
      if (stage) {
        // light standing on the edge of the floor, and the floor itself
        g.save(); g.beginPath(); g.rect(0, 0, W, floor); g.clip(); g.translate(mid, floor); g.scale(1, 0.42); const up2 = g.createRadialGradient(0, 0, 0, 0, 0, W * 0.3); up2.addColorStop(0, rgba((0.42 + beat * 0.15) * k * lit)); up2.addColorStop(1, rgba(0)); g.fillStyle = up2; g.fillRect(-W, -W, W * 2, W); g.restore()
        const fl = g.createLinearGradient(0, floor, 0, H); fl.addColorStop(0, 'rgb(4 6 18 / .92)'); fl.addColorStop(1, 'rgb(4 6 18 / 0)'); g.fillStyle = fl; g.fillRect(0, floor, W, H - floor)
      } else {
      // far away: a glow over the horizon, and hills that slide as the direction changes
      const sky = g.createRadialGradient(mid, hz, 0, mid, hz, W * 0.62); sky.addColorStop(0, rgba((0.34 + beat * 0.12) * k * lit * (e.sun ? 2.2 : 1), e.glow)); sky.addColorStop(0.45, rgba(0.1 * k * lit * (e.sun ? 2.6 : 1), e.glow)); sky.addColorStop(1, rgba(0, e.glow)); g.fillStyle = sky; g.fillRect(0, 0, W, hz + 1)
      if (e.sun) { const x = mid - W * 0.16, r = Math.max(10, air * 0.34), o = g.createRadialGradient(x, hz - r * 0.5, 0, x, hz - r * 0.5, r * 2.4); o.addColorStop(0, `rgb(255 236 190 / ${k})`); o.addColorStop(0.38, `rgb(255 196 120 / ${0.95 * k})`); o.addColorStop(0.46, `rgb(255 150 80 / ${0.4 * k})`); o.addColorStop(1, 'rgb(255 120 70 / 0)'); g.fillStyle = o; g.fillRect(x - r * 3, 0, r * 6, hz + 1) }
      if (e.dark) for (let i = 0; i < 40; i++) { const x = (Math.sin(i * 12.9898) * 43758.5) % 1, y = (Math.sin(i * 78.233) * 12543.1) % 1; g.fillStyle = `rgb(220 230 255 / ${0.25 + 0.4 * Math.abs(x)})`; g.fillRect(Math.abs(x) * W, Math.abs(y) * hz * 0.8, 1.2, 1.2) }
      if (e.hills) for (const [far, tone] of e.hills > 1 ? [[1, 0.62], [0.55, 1]] as const : [[1, 1]] as const) { g.globalAlpha = tone; g.beginPath(); g.moveTo(0, hz + 1); for (let i = 0; i <= 48; i++) { const a = ((((i / 48) * 60 + s.yaw + far * 90) / 360) * 72 * (2 - far) % 72 + 72) % 72, l = Math.floor(a), h = HILLS[l] + (HILLS[l + 1] - HILLS[l]) * (a - l); g.lineTo((i / 48) * W, hz - Math.max(0, h * (e.hills > 1 ? (far === 1 ? 1.45 : 0.75) : 1) * air * Math.min(0.72, e.hills)) ) } g.lineTo(W, hz + 1); g.closePath(); g.fillStyle = (e.hill ?? ['#17213a', '#0a0f1b'])[dim ? 1 : 0]; g.fill() } g.globalAlpha = 1
      // the ground beside the road, then the road itself
      g.fillStyle = down([0, e.ground?.[dim ? 1 : 0] ?? (dim ? '#0b111e' : '#18223a')], [1, dim ? '#05080f' : '#0b1120']); g.fillRect(0, hz, W, H - hz)
      band(-RAIL - 0.5, RAIL + 0.5); g.fillStyle = down([0, dim ? '#141a28' : '#28324a'], [0.4, dim ? '#10141f' : '#1e2639'], [1, dim ? '#0b0e16' : '#161c2b']); g.fill()
      band(-EDGE, EDGE); g.fillStyle = e.tar ? down([0, e.tar[dim ? 1 : 0]], [1, dim ? '#0d1016' : '#1b202b']) : down([0, dim ? '#1a2130' : '#38435c'], [0.25, dim ? '#171c28' : '#2c3548'], [1, dim ? '#10131b' : '#1e2431']); g.fill()
      // worn tracks where tyres run, and the specks of the surface
      if (!e.plain) for (const lane of [-LANE, 0, LANE]) for (const t of [-0.78, 0.78]) { band(lane + t - 0.26, lane + t + 0.26); g.fillStyle = 'rgb(0 0 0 / .1)'; g.fill() }
      if (!e.plain) for (const o of SPECKS) { let z = (o.z - s.roll) % 36; if (z < 0) z += 36; z += zNear; if (z > 34) continue; const [x, y] = at(o.x, z), [, y2] = at(o.x, z + 0.07 + s.v * 0.006), a = 1 - z / 36; if (x < -5 || x > W + 5) continue; g.fillStyle = o.light ? `rgb(190 205 235 / ${0.13 * a * k})` : `rgb(0 0 0 / ${0.3 * a})`; g.fillRect(x, y2, Math.max(0.7, (f / z) * o.w), Math.max(0.7, y - y2)) }
      // the car's own lights on the road ahead
      const [lx, ly] = at(s.lane, 15), beam = g.createRadialGradient(lx, ly, 0, lx, ly, wide * 0.95); beam.addColorStop(0, `rgb(214 229 255 / ${dim ? 0.34 : 0.2})`); beam.addColorStop(0.5, `rgb(190 214 255 / ${dim ? 0.13 : 0.07})`); beam.addColorStop(1, 'rgb(190 214 255 / 0)')
      g.save(); band(-RAIL, RAIL); g.clip(); g.translate(0, ly); g.scale(1, 0.5); g.translate(0, -ly); g.fillStyle = beam; g.fillRect(lx - W, ly - H, W * 2, H * 2); g.restore()
      // lane marks: real strips on the road, each 3 m long, coming towards the viewer
      for (const x of [-LANE / 2, LANE / 2]) for (let z = EVERY - (((s.roll % EVERY) + EVERY) % EVERY) - EVERY; z < 130; z += EVERY) {
        const a = Math.max(zNear, z), b = z + DASH; if (b <= zNear) continue
        const m = (a + b) / 2, q = [at(x - 0.075, a), at(x + 0.075, a), at(x + 0.075, m), at(x + 0.075, b), at(x - 0.075, b), at(x - 0.075, m)]
        g.beginPath(); q.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fillStyle = `rgb(228 236 250 / ${0.86 * k * Math.max(0.08, 1 - a / 125)})`; g.fill()
      }
      }
      if (cockpit) {
        // the car's own lane as a lit floor: a glow, lines along it, lines across it that come closer as fast as the road does, and a bright edge either side
        const half = 2.05, c = cockpit.rich * k * lit; g.save(); g.beginPath(); g.rect(0, floor, W, H - floor); g.clip()
        band(-half, half); g.fillStyle = g.createLinearGradient(0, floor, 0, H); (g.fillStyle as CanvasGradient).addColorStop(0, rgba(0.04 * c)); (g.fillStyle as CanvasGradient).addColorStop(0.55, rgba(0.16 * c)); (g.fillStyle as CanvasGradient).addColorStop(1, rgba((0.5 + beat * 0.2) * c)); g.fill()
        for (let x = -half + 0.45; x < half - 0.1; x += 0.45) { band(x - 0.008, x + 0.008); g.fillStyle = down([0.25, rgba(0)], [1, rgba(0.32 * c)]); g.fill() }
        for (let z = 1.5 - (((s.roll % 1.5) + 1.5) % 1.5); z < 30; z += 1.5) { if (z < zNear) continue; const [x1, y] = at(-half, z), [x2] = at(half, z); g.fillStyle = rgba(0.26 * c * (1 - z / 30)); g.fillRect(x1, y, x2 - x1, Math.max(0.7, (f / z) * 0.014)) }
        for (const side of [-1, 1]) {
          band(side * half, side * (half + 0.9)); g.fillStyle = down([0.2, rgba(0)], [1, rgba(0.2 * c)]); g.fill()
          band(side * half, side * (half + 0.2)); g.fillStyle = down([0.15, rgba(0.35 * k)], [0.5, rgba(0.95 * k * lit)], [1, rgba(0.6 * k * lit)]); g.fill()
        }
        g.restore()
        const [cx] = at(s.lane, NEAR), cy = foot - wide * cockpit.tall * 0.62, halo = g.createRadialGradient(cx, cy, 0, cx, cy, wide * 0.95); halo.addColorStop(0, rgba(0.62 * c)); halo.addColorStop(0.5, rgba(0.26 * c)); halo.addColorStop(1, rgba(0)); g.fillStyle = halo; g.fillRect(cx - wide, cy - wide, wide * 2, wide * 2)
      }
      if (stage) { ground(); return }
      // the solid edge lines, with the accent colour lying softly beside them
      for (const side of [-1, 1]) {
        band(side * (EDGE - 0.62), side * (EDGE + 0.5)); g.fillStyle = down([0, rgba(0.1 * k * lit)], [0.4, rgba((0.22 + beat * 0.1) * k * lit)], [1, rgba((0.3 + beat * 0.12) * k * lit)]); g.fill()
        band(side * (EDGE - 0.16), side * (EDGE - 0.02)); g.fillStyle = down([0, rgba(0.35 * k)], [0.3, `rgb(214 228 255 / ${0.8 * k})`], [1, `rgb(228 238 255 / ${0.9 * k})`]); g.fill()
        if (!e.rail) continue
        // the barrier: two faces, a bright top edge, posts with reflectors
        band(side * RAIL, side * RAIL, 0.42, 0.78); g.fillStyle = down([0, dim ? '#273046' : '#4a5876'], [1, dim ? '#161c2a' : '#2f3a54']); g.fill()
        band(side * RAIL, side * RAIL, 0.74, 0.8); g.fillStyle = `rgb(176 196 236 / ${0.55 * k})`; g.fill()
        for (let z = POSTS - (((s.roll % POSTS) + POSTS) % POSTS); z < 120; z += POSTS) { if (z < zNear) continue; const [x, y] = at(side * RAIL, z), [, y2] = at(side * RAIL, z, 0.82), w = Math.max(0.8, (f / z) * 0.1); if (x < -20 || x > W + 20) continue
          g.fillStyle = dim ? '#1b2232' : '#36425e'; g.fillRect(x - w / 2, y2, w, y - y2); g.fillStyle = `rgb(${side < 0 ? '255 190 110' : '225 235 255'} / ${Math.max(0, 0.9 - z / 130)})`; g.fillRect(x - w * 0.6, y2 + (y - y2) * 0.14, w * 1.2, Math.max(1, (f / z) * 0.12)) }
      }
      if (e.city) {
        // rows of houses with lit windows, and street lamps; they pass by exactly as fast as the road
        const row = 140, seen = HOUSES.map((o) => { let z = (o.z - s.roll) % row; if (z < 0) z += row; return { ...o, z: z + 3 } }).sort((a, b) => b.z - a.z)
        for (const o of seen) { if (o.z > 125) continue
          const near = Math.max(zNear * 1.1, o.z), end = o.z + o.deep, x = o.side * o.back; if (end <= near) continue
          const a = at(x, near), b = at(x, end), at2 = at(x, near, o.h), b2 = at(x, end, o.h), face = at(x + o.side * 9, near), face2 = at(x + o.side * 9, near, o.h), fade = Math.max(0.12, 1 - near / 125)
          const quad = (q: [number, number][], c: string) => { g.beginPath(); q.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fillStyle = c; g.fill() }
          quad([a, face, face2, at2], dim ? '#0c111c' : '#1c2740'); quad([a, b, b2, at2], dim ? '#101725' : '#24314f')
          const floors = Math.floor(o.h / 3.2), cols = Math.floor(o.deep / 2.6)
          for (let fl = 0; fl < floors; fl++) for (let col = 0; col < cols; col++) { const hit = Math.sin((fl * 7.3 + col * 3.1 + o.seed * 50) * 12.9) * 0.5 + 0.5; if (hit < 0.45) continue; const z1 = o.z + col * 2.6 + 0.6, z2 = z1 + 1.4; if (z1 < near) continue; const y1 = fl * 3.2 + 1.4, w1 = at(x, z1, y1), w2 = at(x, z2, y1), w3 = at(x, z2, y1 + 1.5), w4 = at(x, z1, y1 + 1.5); if (Math.abs(w1[0] - w2[0]) < 0.5) continue; quad([w1, w2, w3, w4], `rgb(${hit > 0.8 ? '190 215 255' : '255 214 150'} / ${(0.25 + hit * 0.5) * fade * (dim ? 1 : 0.7)})`) }
        }
        for (let z = 26 - (s.roll % 26); z < 120; z += 26) for (const side of [-1, 1]) { if (z < zNear) continue; const [x, y] = at(side * 7.2, z), [tx, ty] = at(side * 7.2, z, 5.6), [ax, ay] = at(side * 5.7, z, 5.9), q = f / z; g.strokeStyle = dim ? '#2a3346' : '#46557a'; g.lineWidth = Math.max(0.8, q * 0.09); g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.lineTo(ax, ay); g.stroke(); const r = q * 1.1, o = g.createRadialGradient(ax, ay, 0, ax, ay, r); o.addColorStop(0, 'rgb(255 232 190 / .9)'); o.addColorStop(1, 'rgb(255 214 150 / 0)'); g.fillStyle = o; g.fillRect(ax - r, ay - r, r * 2, r * 2) }
      }
      if (e.wet) {
        // the wet road mirrors the tail lights; drops slant with the speed and stay where they are while the car stands
        const [px] = at(s.lane, NEAR); g.save(); g.translate(px, foot); g.scale(1, 0.2); const shine = g.createRadialGradient(0, 0, 0, 0, 0, wide * 0.72); shine.addColorStop(0, 'rgb(255 60 44 / .42)'); shine.addColorStop(0.6, 'rgb(255 60 44 / .16)'); shine.addColorStop(1, 'rgb(255 60 44 / 0)'); g.fillStyle = shine; g.fillRect(-wide, -wide, wide * 2, wide * 2); g.restore()
        g.strokeStyle = `rgb(196 212 240 / ${0.26 * k + 0.06})`; g.lineWidth = 1; g.beginPath(); for (let i = 0; i < 90; i++) { const u = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1), w = Math.abs((Math.sin(i * 78.233) * 12543.123) % 1), y = ((w * H + s.roll * (26 + u * 22)) % (H * 1.1)) - H * 0.05, x = u * W, l = 7 + u * 9, lean = ((x - mid) / W) * Math.min(14, s.v * 0.14); g.moveTo(x, y); g.lineTo(x + lean, y + l) } g.stroke()
      }
      // distance dissolves into the glow
      const hi = air * 0.55, lo = (H - hz) * 0.26, fog = e.fog ? (dim ? e.fog.split(' ').map((v) => Math.round(+v * 0.4)).join(' ') : e.fog) : dim ? '15 24 46' : '40 58 104', mist = g.createLinearGradient(0, hz - hi, 0, hz + lo); mist.addColorStop(0, `rgb(${fog} / 0)`); mist.addColorStop(hi / (hi + lo), `rgb(${fog} / ${e.hills > 1 ? 0.5 : 0.8})`); mist.addColorStop(0.5 + (hi / (hi + lo)) / 2, `rgb(${fog} / .3)`); mist.addColorStop(1, `rgb(${fog} / 0)`); g.fillStyle = mist; g.fillRect(0, hz - hi, W, hi + lo)
      const core = g.createRadialGradient(mid + bend * 9000 * f / FAR, hz, 0, mid, hz, W * 0.4); core.addColorStop(0, e.glow ? rgba((dim ? 0.24 : 0.4) * lit, e.glow) : `rgb(168 200 255 / ${(dim ? 0.2 : 0.34) * lit})`); core.addColorStop(1, rgba(0, e.glow)); g.save(); g.translate(0, hz); g.scale(1, 0.16); g.translate(0, -hz); g.fillStyle = core; g.fillRect(0, hz - W, W, W * 2); g.restore()
      // the car stands on this same road
      ground()
    }
    const off = scene.on(draw), size = new ResizeObserver(() => draw(scene.state())); size.observe(c)
    return () => { off(); size.disconnect() }
  }, [scene, night, mood, p, cockpit])
  return <>
    <canvas ref={ref} data-testid="drive-road" role="img" aria-label="Simulated road. It follows your direction of travel, not the steering wheel." className="absolute inset-0 h-full w-full" />
    <div ref={car} data-testid="drive-car" className="dash-car">{children}</div>
  </>
}
