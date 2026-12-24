import { useEffect, useRef, type RefObject } from 'react'
import { useApp } from '@/store/app'
import { attach, canDraw } from './renderer'

/** True when the orb should transform: switched on, and this device can draw it. */
export function useFx(): boolean {
  return useApp((s) => s.settings.fxEnabled) && canDraw()
}

/** The canvas the shared renderer paints the energy on. `host` is the element holding the warm symbol it replaces. */
export function Energy({ host }: { host: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => (ref.current ? attach({ canvas: ref.current, host: host.current }) : undefined), [host])
  return <canvas ref={ref} aria-hidden className="fx-orb" data-testid="energy-orb" />
}
