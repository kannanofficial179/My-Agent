import { useEffect, useRef, useState, type CSSProperties } from 'react'

/**
 * The one sign in Hobbay that something is loading: the flowing energy in the person’s colour, the same drawing Bobo uses while working.
 * `size` is about how long the shape is, in pixels. Text beside it says what is loading, so it is hidden from screen readers.
 * The drawing code is fetched when first needed; until then, and where it can't be drawn, two soft drops part and join instead.
 */
export function Loader({ size = 18, className = '' }: { size?: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), [live, setLive] = useState(false)
  useEffect(() => {
    let on = true, off: (() => void) | undefined
    void import('@/transform/renderer').then((r) => { if (on && canvas.current && r.canDraw()) { off = r.attach({ canvas: canvas.current, loop: true }); setLive(true) } }, () => undefined)
    return () => { on = false; off?.() }
  }, [])
  return <span aria-hidden data-testid="loader" data-live={live || undefined} className={`loader ${className}`} style={{ width: size, height: size }}>{!live && <><i /><i /></>}<canvas ref={canvas} /></span>
}

/** A song that is loading: a turning ring, in the person's colour. `plain` takes the colour of the text around it, for buttons that are already coloured. */
export const SongRing = ({ size = 20, plain, className = '' }: { size?: number; plain?: boolean; className?: string }) => <span aria-hidden data-testid="song-ring" data-plain={plain || undefined} className={`song-ring ${className}`} style={{ width: size, height: size, '--ring': `${Math.max(2, size / 8)}px` } as CSSProperties} />
