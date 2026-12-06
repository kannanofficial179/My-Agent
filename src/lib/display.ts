import { useCallback, useEffect, useState } from 'react'

/* ------------------------------------------------------------------ *
 * Real Fullscreen API + PWA install detection. Nothing here fakes full
 * screen with CSS: if the browser cannot do it, we say so and point to
 * installing the app instead.
 * ------------------------------------------------------------------ */

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void; webkitFullscreenEnabled?: boolean }
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }

export const fullscreenSupported = () => { const d = document as FsDoc; return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled) }
export const isFullscreen = () => { const d = document as FsDoc; return !!(d.fullscreenElement || d.webkitFullscreenElement) }

export type FsResult = { ok: true } | { ok: false; reason: string }

/** Must be called from a user gesture (tap/click). Never call on load. */
export async function enterFullscreen(): Promise<FsResult> {
  if (!fullscreenSupported()) return { ok: false, reason: 'This browser does not allow full screen for web pages. Install the app instead (see below).' }
  try {
    const el = document.documentElement as FsEl
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' })
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen()
    return { ok: true }
  } catch (e) {
    const name = (e as DOMException)?.name
    return { ok: false, reason: name === 'NotAllowedError' ? 'The browser blocked full screen. Tap the button again, or check that this site is allowed to use it.' : 'Full screen could not be started on this device.' }
  }
}
export async function exitFullscreen(): Promise<FsResult> {
  try {
    const d = document as FsDoc
    if (d.exitFullscreen) await d.exitFullscreen(); else if (d.webkitExitFullscreen) await d.webkitExitFullscreen()
    return { ok: true }
  } catch { return { ok: false, reason: 'Could not leave full screen — press Esc.' } }
}

/** Live fullscreen state; follows Esc and the browser's own exit gestures. */
export function useFullscreen() {
  const [active, setActive] = useState(() => (typeof document !== 'undefined' ? isFullscreen() : false))
  const [error, setError] = useState('')
  useEffect(() => {
    const on = () => { setActive(isFullscreen()); setError('') }
    document.addEventListener('fullscreenchange', on); document.addEventListener('webkitfullscreenchange', on)
    document.addEventListener('fullscreenerror', () => setError('The browser refused full screen.'))
    return () => { document.removeEventListener('fullscreenchange', on); document.removeEventListener('webkitfullscreenchange', on) }
  }, [])
  const enter = useCallback(async () => { const r = await enterFullscreen(); if (!r.ok) setError(r.reason); else setError(''); return r }, [])
  const exit = useCallback(async () => { const r = await exitFullscreen(); if (!r.ok) setError(r.reason); return r }, [])
  return { supported: typeof document !== 'undefined' && fullscreenSupported(), active, error, enter, exit }
}

// ---------- PWA installation ----------
interface BIPEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let deferred: BIPEvent | null = null
const listeners = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIPEvent; listeners.forEach((l) => l()) })
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((l) => l()) })
}

export type Platform = 'ios' | 'android' | 'desktop'
export function detectPlatform(ua = navigator.userAgent): Platform {
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return 'desktop'
}
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

export function useInstall() {
  const [, force] = useState(0)
  const [standalone, setStandalone] = useState(() => isStandalone())
  useEffect(() => {
    const l = () => { force((n) => n + 1); setStandalone(isStandalone()) }
    listeners.add(l)
    const mq = window.matchMedia('(display-mode: standalone)'); mq.addEventListener?.('change', l)
    return () => { listeners.delete(l); mq.removeEventListener?.('change', l) }
  }, [])
  const install = useCallback(async () => { if (!deferred) return 'unavailable' as const; await deferred.prompt(); const c = await deferred.userChoice; deferred = null; force((n) => n + 1); return c.outcome }, [])
  return { canPrompt: !!deferred, standalone, platform: detectPlatform(), install }
}
