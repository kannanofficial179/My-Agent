import { useCallback, useEffect, useRef, useState, type PointerEvent as P } from 'react'
import { Loader } from '@/components/Loader'
import { createPortal } from 'react-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { ChevronLeft, ChevronRight, Download, Expand, Info, Maximize, Pause, Play, RotateCw, Share2, Star, Trash2, X, ZoomIn, ZoomOut } from 'lucide-react'
import { cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { formatOf } from '../logic'
import { srcOf } from '../media'
import type { CloudFile } from '../types'
import { Dark, LocalBar, type LocalActs } from './bits'
import { Facts } from './Facts'
import { act } from './act'

interface Look { k: number; x: number; y: number }
const FIT: Look = { k: 1, x: 0, y: 0 }, MOST = 12

export function PhotoViewer({ file, prev, next, onGo, onClose, local }: { file: CloudFile; prev?: CloudFile; next?: CloudFile; onGo: (f: CloudFile) => void; onClose: () => void; /** Set for a file of this device: it can be uploaded or taken off the list, and has none of the cloud's own actions. */ local?: LocalActs }) {
  const calm = useReducedMotion(), notify = useApp((s) => s.notify)
  const [src, setSrc] = useState(''), [thumb, setThumb] = useState(''), [state, setState] = useState<'loading' | 'ready' | 'error'>('loading'), [why, setWhy] = useState(''), [tries, setTries] = useState(0)
  const [look, setLook] = useState<Look>(FIT), [slip, setSlip] = useState(0), [moving, setMoving] = useState(false), [info, setInfo] = useState(false), [show, setShow] = useState(false), [bars, setBars] = useState(true)
  const stage = useRef<HTMLDivElement>(null), img = useRef<HTMLImageElement>(null), dir = useRef(0), at = useRef(look); at.current = look

  useEffect(() => {
    let on = true; setState('loading'); setSrc(''); setThumb(''); setLook(FIT); setSlip(0)
    if (file.thumbPath) srcOf(file.thumbPath).then((u) => { if (on) setThumb(u) }, () => undefined)
    srcOf(file.path, tries > 0).then((u) => { if (on) setSrc(u) }, (e: Error) => { if (on) { setState('error'); setWhy(local || navigator.onLine ? e.message : 'You’re offline.') } })
    return () => { on = false }
  }, [file.id, file.path, file.thumbPath, tries])   // eslint-disable-line react-hooks/exhaustive-deps
  // the neighbours' small pictures are ready before they are needed; the originals are not fetched early
  useEffect(() => { for (const n of [prev, next]) if (n?.thumbPath) void srcOf(n.thumbPath).then((u) => { new Image().src = u }, () => undefined) }, [prev, next])

  /** The size the photo has on screen when it fits, and how far it may be dragged. */
  const fitted = useCallback(() => { const s = stage.current!, i = img.current; const w = i?.naturalWidth || file.width || 1, h = i?.naturalHeight || file.height || 1, f = Math.min(s.clientWidth / w, s.clientHeight / h, 1); return { f, w: w * f, h: h * f, sw: s.clientWidth, sh: s.clientHeight } }, [file.height, file.width])
  const keep = useCallback((l: Look): Look => { const b = fitted(), k = Math.max(1, Math.min(Math.max(MOST, 1 / b.f), l.k)), mx = Math.max(0, (b.w * k - b.sw) / 2), my = Math.max(0, (b.h * k - b.sh) / 2); return { k, x: Math.max(-mx, Math.min(mx, l.x)), y: Math.max(-my, Math.min(my, l.y)) } }, [fitted])
  /** Zooms so the point under the finger or pointer stays where it is. */
  const zoom = useCallback((to: number, cx0?: number, cy0?: number) => { const r = stage.current!.getBoundingClientRect(), px = (cx0 ?? r.left + r.width / 2) - r.left - r.width / 2, py = (cy0 ?? r.top + r.height / 2) - r.top - r.height / 2; setLook((l) => { const k = keep({ ...l, k: to }).k, q = k / l.k; return keep({ k, x: px - (px - l.x) * q, y: py - (py - l.y) * q }) }) }, [keep])
  const original = () => { const f = fitted().f; if (f >= 1) notify({ title: 'This photo is already at its original size', kind: 'info' }); else zoom(1 / f) }
  const go = useCallback((f: CloudFile | undefined, d: number) => { if (f) { dir.current = d; onGo(f) } else setShow(false) }, [onGo])

  useEffect(() => { if (!show || state !== 'ready') return; const t = setTimeout(() => go(next, 1), 4000); return () => clearTimeout(t) }, [show, state, file.id, next, go])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('[role="alertdialog"], [aria-label="Upload to My Cloud"]') || (e.target as HTMLElement).matches?.('input, textarea')) return
      if (e.key === 'Escape') { if (info) setInfo(false); else if (at.current.k > 1) setLook(FIT); else onClose() }
      else if (e.key === 'ArrowLeft') go(prev, -1); else if (e.key === 'ArrowRight') go(next, 1)
      else if (e.key === '+' || e.key === '=') zoom(at.current.k * 1.4); else if (e.key === '-') zoom(at.current.k / 1.4); else if (e.key === '0') setLook(FIT); else if (e.key === '1') original()
      else if (e.key === 'i') setInfo((v) => !v); else if (e.key === 'f' && !local) void act.favourite([file]); else if (e.key === ' ') setShow((v) => !v); else if (e.key === 'Delete' && !local) void act.trash([file])
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key)
  })
  // wheel must be able to stop the page's own zoom, which React's listener can't
  useEffect(() => { const s = stage.current!; const w = (e: WheelEvent) => { e.preventDefault(); zoom(at.current.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY) }; s.addEventListener('wheel', w, { passive: false }); return () => s.removeEventListener('wheel', w) }, [zoom])

  const fingers = useRef(new Map<number, { x: number; y: number }>()), hold = useRef<{ x: number; y: number; look: Look; gap: number; moved: boolean; t: number } | null>(null), tap = useRef(0), later = useRef<ReturnType<typeof setTimeout>>(undefined)
  const begin = () => { const p = [...fingers.current.values()]; if (!p.length) { hold.current = null; return } const [a, b] = p; hold.current = { x: b ? (a.x + b.x) / 2 : a.x, y: b ? (a.y + b.y) / 2 : a.y, look: at.current, gap: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0, moved: !!hold.current?.moved || !!b, t: Date.now() } }
  const down = (e: P) => { if (e.button) return; stage.current!.setPointerCapture?.(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); begin(); setMoving(true) }
  const move = (e: P) => {
    const h = hold.current; if (!h || !fingers.current.has(e.pointerId)) return
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); const [a, b] = [...fingers.current.values()], x = b ? (a.x + b.x) / 2 : a.x, y = b ? (a.y + b.y) / 2 : a.y
    if (Math.hypot(x - h.x, y - h.y) > 6) h.moved = true
    if (b && h.gap) { const r = stage.current!.getBoundingClientRect(), k = h.look.k * (Math.hypot(a.x - b.x, a.y - b.y) / h.gap), q = Math.max(1, k) / h.look.k, px = h.x - r.left - r.width / 2, py = h.y - r.top - r.height / 2; setLook(keep({ k, x: px - (px - h.look.x) * q + (x - h.x), y: py - (py - h.look.y) * q + (y - h.y) })) }
    else if (h.look.k > 1) setLook(keep({ ...h.look, x: h.look.x + x - h.x, y: h.look.y + y - h.y }))
    else if (h.moved) setSlip((x - h.x > 0 && !prev) || (x - h.x < 0 && !next) ? (x - h.x) / 4 : x - h.x)
  }
  const up = (e: P) => {
    const h = hold.current, had = fingers.current.size; fingers.current.delete(e.pointerId); if (fingers.current.size) { begin(); return }
    hold.current = null; setMoving(false); setSlip(0); if (!h || had > 1 || e.type === 'pointercancel') return
    const dx = e.clientX - h.x
    if (h.moved) { if (h.look.k === 1 && (Math.abs(dx) > 90 || (Math.abs(dx) > 35 && Date.now() - h.t < 300)) && Math.abs(dx) > Math.abs(e.clientY - h.y)) { if (dx > 0 && prev) go(prev, -1); else if (dx < 0 && next) go(next, 1) } return }
    clearTimeout(later.current)
    if (Date.now() - tap.current < 300) { tap.current = 0; if (at.current.k > 1) setLook(FIT); else zoom(2.5, e.clientX, e.clientY) } else { tap.current = Date.now(); later.current = setTimeout(() => setBars((v) => !v), 310) }
  }
  useEffect(() => () => clearTimeout(later.current), [])

  const ease = moving || calm ? 'none' : 'transform .28s cubic-bezier(.2,.8,.2,1)'
  const veil = cx('absolute inset-x-0 z-10 flex items-center gap-1 px-2 text-white transition-opacity duration-200 sm:px-4', bars ? 'opacity-100' : 'pointer-events-none opacity-0')
  return createPortal(
    <motion.div role="dialog" aria-modal="true" aria-label={`Photo: ${file.name}`} data-testid="photo-viewer" initial={calm ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} className="fixed inset-0 z-[80] flex bg-[#0c0b0a] text-white">
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div className={cx(veil, 'top-0 bg-gradient-to-b from-black/65 to-transparent pb-8 pt-[max(8px,env(safe-area-inset-top))]')}>
          <Dark label="Close" onClick={onClose}><X size={20} /></Dark>
          <div className="min-w-0 flex-1 px-1"><div className="truncate text-[14px] font-medium">{file.name}</div><div className="text-[12px] text-white/60">{local ? 'On this device' : 'In My Cloud'}</div></div>
          {local ? <LocalBar f={file} acts={local} /> : <Dark label={file.favourite ? 'Remove from favourites' : 'Add to favourites'} on={file.favourite} onClick={() => void act.favourite([file])}><Star size={19} fill={file.favourite ? 'currentColor' : 'none'} /></Dark>}
          <Dark label="Photo details" on={info} onClick={() => setInfo((v) => !v)}><Info size={19} /></Dark>
          {!local && typeof navigator.share === 'function' && <Dark label="Share" className="max-sm:hidden" onClick={() => void act.share(file)}><Share2 size={18} /></Dark>}
          {!local && <><Dark label="Download" onClick={() => void act.download([file])}><Download size={19} /></Dark>
            <Dark label="Delete" onClick={() => void act.trash([file])}><Trash2 size={18} /></Dark></>}
        </div>
        <div ref={stage} data-testid="photo-stage" data-zoom={look.k.toFixed(2)} className={cx('absolute inset-0 touch-none select-none', look.k > 1 ? (moving ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <motion.div key={file.id} initial={calm || !dir.current ? false : { opacity: 0, x: 50 * dir.current }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }} className="absolute inset-0">
            {thumb && state !== 'ready' && <img src={thumb} alt="" draggable={false} className="absolute inset-0 h-full w-full object-contain opacity-60 blur-[6px]" />}
            {src && state !== 'error' && <img ref={img} src={src} alt={file.name} draggable={false} decoding="async" onLoad={() => setState('ready')} onError={() => { setState('error'); setWhy(!local && !navigator.onLine ? 'You’re offline.' : /heic|heif|tiff/.test(file.mime) ? `This browser can’t show ${formatOf(file)} photos. ${local ? 'Open it in a photo app on your device.' : 'The original is safe: download it to open it in a photo app.'}` : 'The photo couldn’t be loaded.') }}
              style={{ transform: `translate3d(${look.x + slip}px, ${look.y}px, 0) scale(${look.k})`, transition: ease }} className={cx('absolute inset-0 m-auto max-h-full max-w-full object-contain', state === 'ready' ? 'opacity-100' : 'opacity-0')} />}
          </motion.div>
          {state === 'loading' && <span role="status" aria-label="Loading photo" className="pointer-events-none absolute inset-0 grid place-items-center"><Loader size={44} /></span>}
        </div>
        {state === 'error' && <div role="alert" className="absolute inset-0 grid place-items-center p-6"><div className="max-w-sm text-center text-[14px] text-white/85"><p>{why}</p><button onClick={() => setTries((n) => n + 1)} className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-white/15 px-5 font-medium hover:bg-white/25"><RotateCw size={15} />Try again</button></div></div>}
        {prev && <Dark label="Previous photo" onClick={() => go(prev, -1)} className={cx('absolute left-3 top-1/2 z-10 -mt-5 bg-black/35 max-sm:hidden', !bars && 'opacity-0')}><ChevronLeft size={22} /></Dark>}
        {next && <Dark label="Next photo" onClick={() => go(next, 1)} className={cx('absolute right-3 top-1/2 z-10 -mt-5 bg-black/35 max-sm:hidden', !bars && 'opacity-0')}><ChevronRight size={22} /></Dark>}
        <div className={cx(veil, 'bottom-0 justify-center bg-gradient-to-t from-black/65 to-transparent pb-[max(10px,env(safe-area-inset-bottom))] pt-8')}>
          <Dark label="Zoom out" disabled={look.k <= 1} onClick={() => zoom(look.k / 1.5)}><ZoomOut size={19} /></Dark>
          <Dark label="Zoom in" onClick={() => zoom(look.k * 1.5)}><ZoomIn size={19} /></Dark>
          <Dark label="Fit to screen" on={look.k === 1} onClick={() => setLook(FIT)}><Expand size={18} /></Dark>
          <Dark label="Original size" onClick={original}><Maximize size={18} /></Dark>
          <Dark label={show ? 'Stop slideshow' : 'Start slideshow'} on={show} disabled={!next && !show} onClick={() => setShow((v) => !v)}>{show ? <Pause size={19} /> : <Play size={19} />}</Dark>
          {!local && typeof navigator.share === 'function' && <Dark label="Share" className="sm:hidden" onClick={() => void act.share(file)}><Share2 size={18} /></Dark>}
        </div>
      </div>
      {info && <aside aria-label="Photo details" className="absolute inset-x-0 bottom-0 z-20 max-h-[60%] overflow-auto rounded-t-3xl bg-[#1b1917] p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:static sm:max-h-none sm:w-80 sm:rounded-none"><div className="mb-3 flex items-center justify-between"><h2 className="text-[16px] font-semibold">Details</h2><Dark label="Close details" onClick={() => setInfo(false)}><X size={17} /></Dark></div><Facts f={file} dark /></aside>}
    </motion.div>, document.body)
}
