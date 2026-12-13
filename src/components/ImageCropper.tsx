import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { Button, cx } from '@/components/ui'

export interface Cropped { blob: Blob; dataUrl: string }
interface Props {
  file: File
  /** Width ÷ height of the result. 1 = square. */
  aspect?: number
  /** Width in pixels of the saved picture. */
  outWidth?: number
  /** Show a round guide (for profile pictures; the saved picture is still square). */
  round?: boolean
  title?: string
  onCancel: () => void
  onDone: (c: Cropped) => void
  /** When given, a button offers to use the picture without cropping. */
  onSkip?: () => void
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** Drag to position, zoom with the slider, wheel or +/-, arrow keys nudge. Nothing leaves the device. */
export function ImageCropper({ file, aspect = 1, outWidth = 256, round, title = 'Crop picture', onCancel, onDone, onSkip }: Props) {
  const [img, setImg] = useState<HTMLImageElement | null>(null); const [error, setError] = useState('')
  const [zoom, setZoom] = useState(1); const [pos, setPos] = useState({ x: 0, y: 0 }); const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null)
  const W = Math.min(340, (typeof window === 'undefined' ? 340 : window.innerWidth) - 72); const H = Math.round(W / aspect)
  useEffect(() => {
    const url = URL.createObjectURL(file); const el = new Image()
    el.onload = () => setImg(el); el.onerror = () => setError('That picture could not be opened.'); el.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  const base = useMemo(() => (img ? Math.max(W / img.naturalWidth, H / img.naturalHeight) : 1), [img, W, H])
  const s = base * zoom
  const fit = useCallback((x: number, y: number, sc: number) => img ? { x: clamp(x, W - img.naturalWidth * sc, 0), y: clamp(y, H - img.naturalHeight * sc, 0) } : { x: 0, y: 0 }, [img, W, H])
  useEffect(() => { if (img) setPos(fit((W - img.naturalWidth * base) / 2, (H - img.naturalHeight * base) / 2, base)) }, [img, base, fit, W, H])
  const zoomTo = (z: number) => {
    if (!img) return; const nz = clamp(z, 1, 5); const ns = base * nz
    const cx0 = (W / 2 - pos.x) / s, cy0 = (H / 2 - pos.y) / s    // keep the middle of the frame where it is
    setZoom(nz); setPos(fit(W / 2 - cx0 * ns, H / 2 - cy0 * ns, ns))
  }
  const move = (dx: number, dy: number) => setPos((p) => fit(p.x + dx, p.y + dy, s))
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 20 : 6
    if (e.key === 'ArrowLeft') move(step, 0); else if (e.key === 'ArrowRight') move(-step, 0); else if (e.key === 'ArrowUp') move(0, step); else if (e.key === 'ArrowDown') move(0, -step)
    else if (e.key === '+' || e.key === '=') zoomTo(zoom + 0.2); else if (e.key === '-') zoomTo(zoom - 0.2); else return
    e.preventDefault()
  }
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onCancel])
  const done = async () => {
    if (!img) return
    const cw = outWidth, ch = Math.round(outWidth / aspect); const c = document.createElement('canvas'); c.width = cw; c.height = ch
    const ctx = c.getContext('2d'); if (!ctx) return setError('Cropping isn’t available in this browser.')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch)
    ctx.drawImage(img, -pos.x / s, -pos.y / s, W / s, H / s, 0, 0, cw, ch)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88)); if (!blob) return setError('The picture could not be saved.')
    onDone({ blob, dataUrl: c.toDataURL('image/jpeg', 0.88) })
  }
  return createPortal(
    <div className="fixed inset-0 z-[95] grid place-items-center bg-black/40 p-3 backdrop-blur-sm" onMouseDown={onCancel}>
      <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()} className="glass glass-strong w-full max-w-[420px] rounded-3xl p-5 shadow-2xl">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-0.5 text-[13px] text-muted">Drag to move, and zoom to choose what to keep.</p>
        {error ? <p role="alert" className="my-6 text-sm text-bad">{error}</p> : (
          <div className="mt-4 grid place-items-center">
            <div tabIndex={0} role="img" aria-label="Crop area. Use arrow keys to move and plus or minus to zoom." onKeyDown={onKey}
              onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y } }}
              onPointerMove={(e) => { const d = drag.current; if (d) setPos(fit(d.px + e.clientX - d.x, d.py + e.clientY - d.y, s)) }}
              onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
              onWheel={(e) => zoomTo(zoom - Math.sign(e.deltaY) * 0.15)}
              className={cx('relative cursor-grab touch-none select-none overflow-hidden bg-surface-3 outline-none ring-1 ring-line focus-visible:ring-2 focus-visible:ring-accent active:cursor-grabbing', round ? 'rounded-full' : 'rounded-2xl')} style={{ width: W, height: H }}>
              {img && <img src={img.src} alt="" draggable={false} className="pointer-events-none absolute left-0 top-0 max-w-none" style={{ width: img.naturalWidth * s, height: img.naturalHeight * s, transform: `translate(${pos.x}px, ${pos.y}px)` }} />}
              {!img && <div className="grid h-full place-items-center text-sm text-muted">Loading…</div>}
              {!round && <div aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-40">{Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/50" />)}</div>}
            </div>
            <div className="mt-4 flex w-full items-center gap-2">
              <button type="button" onClick={() => zoomTo(zoom - 0.25)} aria-label="Zoom out" className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-muted hover:text-ink"><Minus size={14} /></button>
              <input type="range" min={1} max={5} step={0.01} value={zoom} onChange={(e) => zoomTo(Number(e.target.value))} aria-label="Zoom" className="music-range min-w-0 flex-1" />
              <button type="button" onClick={() => zoomTo(zoom + 0.25)} aria-label="Zoom in" className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-muted hover:text-ink"><Plus size={14} /></button>
              <button type="button" onClick={() => { if (img) { setZoom(1); setPos(fit((W - img.naturalWidth * base) / 2, (H - img.naturalHeight * base) / 2, base)) } }} aria-label="Reset crop" className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-muted hover:text-ink"><RotateCcw size={14} /></button>
            </div>
          </div>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {onSkip && <Button type="button" variant="ghost" className="mr-auto" onClick={onSkip}>Use whole picture</Button>}
          <Button type="button" onClick={onCancel}>Cancel</Button>
          <Button type="button" variant="primary" disabled={!img || !!error} onClick={() => void done()}>Use this crop</Button>
        </div>
      </div>
    </div>, document.body)
}
