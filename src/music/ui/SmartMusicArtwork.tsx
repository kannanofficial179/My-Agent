import { useEffect, useState, type ReactNode } from 'react'
import { cx } from '@/components/ui'
import { imageSrc, knownCopy, savedCopy } from '../posters'
import { findFocus, knownFocus } from './focus'
import type { Focal } from '../faces'

/** Where to place the square cut: your own setting, else what the picture shows (faces first), else the middle. */
export function useFocal(src: string | null | undefined, own?: Focal): Focal {
  const [found, setFound] = useState<Focal>(() => (src && knownFocus(src)) || { x: 0.5, y: 0.5 })
  useEffect(() => {
    if (!src || own) return
    let live = true
    setFound(knownFocus(src) ?? { x: 0.5, y: 0.5 })
    void findFocus(src).then((f) => { if (live) setFound(f) })
    return () => { live = false }
  }, [src, own])
  return own ?? found
}
export const position = (f: Focal) => `${Math.round(f.x * 100)}% ${Math.round(f.y * 100)}%`

/**
 * A saved picture filling a square space. The original is never altered: it is only positioned. If the saveable copy
 * won't load, the plain address is tried; only then the stand-in shows, and it is tried again when back online.
 */
export function SmartMusicArtwork({ url, className, focal, fallback = null }: { url: string; className: string; focal?: Focal; fallback?: ReactNode }) {
  // which picture has loaded, not a flag reset in an effect: a saved copy can finish loading before effects run
  const [step, setStep] = useState(0); const [loaded, setLoaded] = useState<string | null>(null)
  useEffect(() => { setStep(0); const again = () => setStep(0); window.addEventListener('online', again); return () => window.removeEventListener('online', again) }, [url])
  const at = useFocal(imageSrc(url), focal)
  // the picture saved on this device comes first; the network only when there is none
  const [copy, setCopy] = useState(() => ({ url, src: knownCopy(imageSrc(url)) }))
  useEffect(() => { let live = true; void savedCopy(imageSrc(url)).then((src) => { if (live) setCopy({ url, src }) }); return () => { live = false } }, [url])
  const mine = copy.url === url ? copy.src : knownCopy(imageSrc(url))
  if (step > 1) return <>{fallback}</>
  if (mine === undefined) return <span aria-hidden className={cx(className, 'aspect-square')} />
  const saved = step ? null : mine
  const src = saved ?? (step ? url : imageSrc(url))
  const ready = loaded === src
  return <img key={step} src={src} crossOrigin={step || saved ? undefined : 'anonymous'} alt="" width={500} height={500} loading="lazy" decoding="async" draggable={false}
    onLoad={() => setLoaded(src)} onError={() => setStep(step + 1)} style={{ objectPosition: position(at) }} className={cx(className, 'aspect-square object-cover transition-opacity duration-300', ready ? 'opacity-100' : 'opacity-0')} />
}
