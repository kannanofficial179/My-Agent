/**
 * How the phone sheet moves: it follows the finger between full height, a low peek and closed, then glides to the nearest one.
 * It slides and never changes size, which is what keeps it smooth. One swipe down can scroll back to the top and carry on
 * into shrinking the sheet. Wide screens show it as a fixed card.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { animate, useMotionValue } from 'framer-motion'

const FULL = 92; const LOW = 56            // share of the screen's height, matching the sheet's own h-[92dvh]
const FLICK = 0.45                          // px per ms: faster than this, the direction decides
// An even, unhurried slide, so every position on the way is seen. It plays even where the device asks for reduced motion (Windows
// with animation effects off does): without it the sheet jumps from one size to another, which was reported as broken.
export const glide = { type: 'tween', duration: 0.9, ease: [0.37, 0, 0.23, 1] } as const
const FOLLOW = 0.4                          // while held, the sheet gives only this much of the finger's travel; the glide does the rest

interface Gesture { x0: number; y0: number; base: number; at: number; scroller: Element | null; mode: 'drag' | 'scroll' | 'ignore' | null; y: number; t: number; v: number }

/** `pinned`: held at full height (a profile is open), so it can't be pulled down. */
export function useSheetDrag(box: RefObject<HTMLDivElement | null>, o: { pinned: boolean; onClose: () => void }) {
  const [raised, setRaised] = useState(false)
  const phone = !window.matchMedia?.('(min-width: 640px)').matches
  const full = raised || o.pinned
  const y = useMotionValue(window.innerHeight)
  const now = useRef({ full, pinned: o.pinned, onClose: o.onClose })
  now.current = { full, pinned: o.pinned, onClose: o.onClose }
  const scrolledAt = useRef(0); const wheeledAt = useRef(0)

  const height = useCallback(() => box.current?.offsetHeight || (window.innerHeight * FULL) / 100, [box])
  const lowAt = useCallback(() => (phone ? height() * (1 - LOW / FULL) : 0), [phone, height])
  const settle = useCallback((toFull: boolean) => {
    const to = toFull ? 0 : lowAt()
    if (!toFull) box.current?.querySelectorAll('[data-scroll]').forEach((s) => { s.scrollTop = 0 })
    void animate(y, to, glide)
  }, [box, y, lowAt])
  useEffect(() => { settle(full) }, [full, settle])

  useEffect(() => {
    const el = box.current
    if (!el || !phone) return
    let g: Gesture | null = null
    const start = (e: TouchEvent) => {
      if (e.touches.length > 1) { g = null; return }
      y.stop()                                                    // a finger catches the sheet mid-glide
      const p = e.touches[0]
      g = { x0: p.clientX ?? 0, y0: p.clientY, base: y.get(), at: y.get(), scroller: (e.target as Element).closest('[data-scroll]'), mode: null, y: p.clientY, t: e.timeStamp, v: 0 }
    }
    const move = (e: TouchEvent) => {
      if (!g) return
      const p = e.touches[0]; const dx = (p.clientX ?? 0) - g.x0; const dy = p.clientY - g.y0
      const atTop = () => (g!.scroller?.scrollTop ?? 0) <= 0
      if (!g.mode) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return
        const { full, pinned } = now.current
        g.mode = Math.abs(dx) > Math.abs(dy) ? 'ignore' : !full || (!pinned && dy > 0 && atTop()) ? 'drag' : 'scroll'
      } else if (g.mode === 'scroll' && !now.current.pinned && p.clientY > g.y && atTop()) {
        // the text reached its top while the finger is still going down: the sheet takes over
        g.mode = 'drag'; g.y0 = g.y; g.base = y.get(); g.at = g.base
      }
      if (g.mode === 'drag') {
        if (e.cancelable) e.preventDefault()
        g.at = Math.max(0, g.base + p.clientY - g.y0)             // where the finger asks for
        y.set(g.base + (g.at - g.base) * FOLLOW)
      }
      g.v = (p.clientY - g.y) / Math.max(1, e.timeStamp - g.t); g.y = p.clientY; g.t = e.timeStamp
    }
    const end = (e: TouchEvent) => {
      const done = g; g = null
      if (!done) return
      if (done.mode !== 'drag') { settle(now.current.full); return }
      const at = done.at; const low = lowAt(); const gone = height()
      const v = e.type === 'touchcancel' || e.timeStamp - done.t > 100 ? 0 : done.v
      const to = v > FLICK ? (at < low - 1 ? low : gone) : v < -FLICK ? (at > low + 1 ? low : 0)
        : [0, low, gone].reduce((best, x) => (Math.abs(x - at) < Math.abs(best - at) ? x : best))
      if (to === gone) { now.current.onClose(); return }
      setRaised(to === 0); settle(to === 0)
    }
    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })      // so a drag can stop the page scrolling under it
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end)
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end) }
  }, [box, phone, y, settle, lowAt, height])

  return {
    y, raised, setRaised, full,
    /** For each scrolling page inside the sheet. */
    onScroll: (e: React.UIEvent<HTMLElement>) => { scrolledAt.current = Date.now(); if (e.currentTarget.scrollTop > 8) setRaised(true) },
    /** A mouse wheel or trackpad in a narrow window. */
    onWheel: (e: React.WheelEvent) => {
      if (!phone || o.pinned || Date.now() - wheeledAt.current < 500) return
      const scroller = (e.target as Element).closest('[data-scroll]')
      const up = e.deltaY < 0 && raised && (scroller?.scrollTop ?? 0) <= 0 && Date.now() - scrolledAt.current > 250
      if ((e.deltaY > 0 && !raised) || up) { wheeledAt.current = Date.now(); setRaised(!up) }
    },
  }
}
