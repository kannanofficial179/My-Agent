/**
 * Zooming into a video, as in the YouTube app: two fingers apart zoom in, together zoom out, and it stays where you let go.
 * Zoomed in, one finger moves the picture. With a mouse: Ctrl and the wheel (a trackpad's pinch is the same), and drag.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

export interface View { k: number; x: number; y: number }
export const PLAIN: View = { k: 1, x: 0, y: 0 }, MOST = 5
/** The picture's size when all of it shows. */
const contain = (w: number, h: number, ratio: number) => (w / h > ratio ? { w: h * ratio, h } : { w, h: w / ratio })
/** How much zoom covers the whole screen, with no black bars. */
export const fillOf = (w: number, h: number, ratio: number) => { if (!(w > 0 && h > 0 && ratio > 0)) return 1; const p = contain(w, h, ratio); return Math.max(w / p.w, h / p.h) }
/** Keeps the zoom in range and the picture's edge from being pulled into the screen. */
export function hold(v: View, w: number, h: number, ratio: number): View {
  const k = Math.min(MOST, Math.max(1, v.k)), p = contain(w, h, ratio), mx = Math.max(0, (p.w * k - w) / 2), my = Math.max(0, (p.h * k - h) / 2), within = (n: number, m: number) => Math.min(m, Math.max(-m, n)) + 0
  return { k, x: within(v.x, mx), y: within(v.y, my) }
}
/** The zoom `k` with the spot that was under the fingers still under them. */
export const around = (from: View, k: number, was: { x: number; y: number }, now = was): View => ({ k, x: now.x - ((was.x - from.x) * k) / from.k, y: now.y - ((was.y - from.y) * k) / from.k })
/** Letting go near a natural size takes it: the whole picture, or the filled screen. */
export const settle = (k: number, fill: number) => (k < 1.06 ? 1 : fill > 1.02 && Math.abs(k - fill) < 0.07 * fill ? fill : k)

interface Options { on: boolean; picture: RefObject<HTMLElement | null>; ratio: () => number; /** the player lies on its side: the picture's left to right runs down the screen */ turned?: boolean; /** a new value starts over */ of?: string }
export interface Zoom { surface: (el: HTMLElement | null) => void; label: string; /** the touch that is ending moved the picture: it is not a tap or a swipe */ took: () => boolean }

export function useZoom({ on, picture, ratio, turned = false, of }: Options): Zoom {
  const [el, surface] = useState<HTMLElement | null>(null), [label, setLabel] = useState('')
  const view = useRef(PLAIN), used = useRef(false), hide = useRef<ReturnType<typeof setTimeout>>(undefined), now = useRef({ ratio, turned }); now.current = { ratio, turned }
  const size = useCallback(() => ({ w: el?.offsetWidth ?? 0, h: el?.offsetHeight ?? 0, r: now.current.ratio() }), [el])
  const show = useCallback((v: View, smooth = false) => {
    const { w, h, r } = size(), p = picture.current; if (!p) return
    view.current = w && h ? hold(v, w, h, r) : PLAIN; const c = view.current
    p.style.transition = smooth ? 'transform .18s ease-out' : ''; p.style.transform = c.k === 1 ? '' : `translate(${c.x}px, ${c.y}px) scale(${c.k})`
    // where the middle of the picture is now, for what must lie exactly over it
    const inside = Math.abs(c.x) < w / 2 - 36 && Math.abs(c.y) < h / 2 - 36, set = (n: string, v: string) => el?.style.setProperty(n, v)
    set('--px', `${c.x}px`); set('--py', `${c.y}px`); set('--pk', String(c.k)); set('--bx', inside ? `${c.x}px` : '0px'); set('--by', inside ? `${c.y}px` : '0px'); set('--bk', String(inside ? Math.max(1, c.k * 0.8) : 1))
  }, [picture, size, el])
  const say = useCallback(() => {
    const c = view.current.k, { w, h, r } = size(), f = fillOf(w, h, r)
    setLabel(c === 1 ? 'Original size' : f > 1.02 && Math.abs(c - f) < 0.01 ? 'Zoomed to fill' : `${c.toFixed(1)}×`); clearTimeout(hide.current); hide.current = setTimeout(() => setLabel(''), 900)
  }, [size])
  useEffect(() => () => clearTimeout(hide.current), [])
  useEffect(() => { show(PLAIN); setLabel('') }, [on, of, show])
  // the screen turned or changed size: the zoom stays, its limits move
  useEffect(() => {
    if (!on || !el) return
    const fit = () => show(view.current); fit()
    if (typeof ResizeObserver === 'undefined') return
    const o = new ResizeObserver(fit); o.observe(el); return () => o.disconnect()
  }, [on, el, turned, show, size])
  useEffect(() => {
    if (!on || !el) return
    // measured from the middle of the player, along the picture's own directions
    const spot = (cx: number, cy: number) => { const b = el.getBoundingClientRect(), x = cx - b.left - b.width / 2, y = cy - b.top - b.height / 2; return now.current.turned ? { x: y, y: -x } : { x, y } }
    let two: { from: View; at: { x: number; y: number }; gap: number } | null = null, one: { from: View; at: { x: number; y: number } } | null = null, moved = false
    const isControl = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('button,input,select,[role="slider"]')
    const beyond = () => { const { w, h, r } = size(); return view.current.k > fillOf(w, h, r) + 0.02 }          // at "fill" a swipe down still leaves full screen
    const pair = (t: TouchList) => { const a = spot(t[0].clientX, t[0].clientY), b = spot(t[1].clientX, t[1].clientY); return { at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) } }
    const end = () => { const { w, h, r } = size(), f = fillOf(w, h, r), v = view.current, to = settle(v.k, f); show(to === v.k ? v : to === 1 ? PLAIN : { k: to, x: (v.x * to) / v.k, y: (v.y * to) / v.k }, true); say() }
    const start = (e: TouchEvent) => {
      if (e.touches.length === 1) { used.current = false; one = beyond() && !isControl(e.target) ? { from: view.current, at: spot(e.touches[0].clientX, e.touches[0].clientY) } : null }
      else if (e.touches.length === 2) { one = null; used.current = true; two = { from: view.current, ...pair(e.touches) } }
    }
    const move = (e: TouchEvent) => {
      if (two && e.touches.length >= 2) { e.preventDefault(); const p = pair(e.touches), k = Math.min(MOST, Math.max(1, (two.from.k * p.gap) / two.gap)); show(around(two.from, k, two.at, p.at)); setLabel(`${view.current.k.toFixed(1)}×`); clearTimeout(hide.current) }
      else if (one && e.touches.length === 1) { const s = spot(e.touches[0].clientX, e.touches[0].clientY), dx = s.x - one.at.x, dy = s.y - one.at.y; if (!used.current && Math.hypot(dx, dy) < 8) return; used.current = true; e.preventDefault(); show({ k: one.from.k, x: one.from.x + dx, y: one.from.y + dy }) }
    }
    const lift = (e: TouchEvent) => { if (two && e.touches.length < 2) { two = null; end() } if (!e.touches.length) one = null }
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey) return; e.preventDefault(); const v = view.current, k = Math.min(MOST, Math.max(1, v.k * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 160))); show(k < 1.01 ? PLAIN : around(v, k, spot(e.clientX, e.clientY))); say() }
    const press = (e: MouseEvent) => {
      used.current = false; if (e.button || view.current.k === 1 || isControl(e.target)) return
      const from = view.current, at = spot(e.clientX, e.clientY); moved = false
      const drag = (m: MouseEvent) => { const s = spot(m.clientX, m.clientY); if (!moved && Math.hypot(s.x - at.x, s.y - at.y) < 5) return; moved = used.current = true; show({ k: from.k, x: from.x + s.x - at.x, y: from.y + s.y - at.y }) }
      const drop = () => { window.removeEventListener('mousemove', drag); window.removeEventListener('mouseup', drop) }
      window.addEventListener('mousemove', drag); window.addEventListener('mouseup', drop)
    }
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchmove', move, { passive: false }); el.addEventListener('touchend', lift); el.addEventListener('touchcancel', lift); el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('mousedown', press)
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', lift); el.removeEventListener('touchcancel', lift); el.removeEventListener('wheel', wheel); el.removeEventListener('mousedown', press) }
  }, [on, el, show, say, size])
  const took = useCallback(() => used.current, [])
  return { surface, label, took }
}
