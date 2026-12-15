import { useEffect, useMemo, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import jsQR from 'jsqr'
import { Camera, CameraOff, Check, Copy, RefreshCw } from 'lucide-react'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui'

/** A QR code made on this device (qrcode-generator, MIT). The text never leaves the page. */
export function QrCode({ text, label, compact }: { text: string; label: string; compact?: boolean }) {
  const svg = useMemo(() => {
    try { const q = qrcode(0, 'L'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) } catch { return null }
  }, [text])
  if (!svg) return <p role="alert" className="rounded-2xl bg-warn/10 p-3 text-[13px] text-warn">This code is too long for a QR picture. Use “Copy code” and paste it on the other device.</p>
  return <div role="img" aria-label={label} className={`mx-auto aspect-square w-full overflow-hidden rounded-2xl bg-white p-2 [&>svg]:h-full [&>svg]:w-full ${compact ? '' : 'max-w-[260px] border border-line'}`} dangerouslySetInnerHTML={{ __html: svg }} />
}

/** Reads a QR code from the camera (jsQR, Apache-2.0). The camera is only opened after the person taps, and stopped when this unmounts. */
export function Scanner({ onText, hint }: { onText: (text: string) => void; hint?: string }) {
  const video = useRef<HTMLVideoElement>(null); const [on, setOn] = useState(false); const [err, setErr] = useState('')
  useEffect(() => {
    if (!on) return
    let stop = false; let stream: MediaStream | null = null; let raf = 0
    const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (stop) return stream.getTracks().forEach((t) => t.stop())
        const v = video.current!; v.srcObject = stream; v.setAttribute('playsinline', 'true'); await v.play()
        const tick = () => {
          if (stop) return
          if (v.readyState >= 2 && ctx && v.videoWidth) {
            canvas.width = v.videoWidth; canvas.height = v.videoHeight; ctx.drawImage(v, 0, 0)
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height); const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
            if (r?.data) { stop = true; stream?.getTracks().forEach((t) => t.stop()); setOn(false); return onText(r.data) }
          }
          raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      } catch (e) {
        const n = (e as { name?: string }).name
        setErr(n === 'NotAllowedError' ? 'Camera permission was denied. Allow the camera for this site, or paste the code instead.' : n === 'NotFoundError' ? 'No camera was found. Paste the code instead.' : 'The camera couldn’t be started. Paste the code instead.'); setOn(false)
      }
    })()
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()) }
  }, [on, onText])
  return (
    <div>
      {on ? <div className="relative mx-auto aspect-square w-full max-w-[300px] overflow-hidden rounded-2xl border border-line bg-black"><video ref={video} muted playsInline className="h-full w-full object-cover" aria-label="Camera view" /><span aria-hidden className="pointer-events-none absolute inset-6 rounded-xl border-2 border-white/70" /></div>
        : <Button onClick={() => { setErr(''); setOn(true) }} icon={<Camera size={16} />}>Scan with camera</Button>}
      {on && <div className="mt-2 text-center"><Button size="sm" variant="ghost" onClick={() => setOn(false)} icon={<CameraOff size={14} />}>Stop camera</Button></div>}
      {hint && !on && <p className="m-meta mt-2">{hint}</p>}
      {err && <p role="alert" className="mt-2 text-[13px] text-bad">{err}</p>}
    </div>
  )
}

/** The QR as a compact card: a small, high-contrast code (always black on white), a real countdown, and Copy / Refresh. */
export function QrCard({ text, label, left, expired, onRefresh, onCopy, copied, still }: { text: string; label: string; left: number | null; expired: boolean; onRefresh: () => void; onCopy: () => void; copied: boolean; still?: boolean }) {
  return (
    <div className="mx-auto w-full max-w-[300px] rounded-[26px] border border-white/70 bg-white/70 p-4 shadow-[0_18px_40px_-24px_rgba(90,68,26,.5)] backdrop-blur-xl">
      <div className="relative mx-auto w-[168px]">
        <div className={expired ? 'opacity-15 blur-[2px] transition' : 'transition'}><QrCode text={text} label={label} compact /></div>
        {!expired && !still && <motion.span aria-hidden className="pointer-events-none absolute inset-x-1 h-[2px] rounded-full bg-gradient-to-r from-transparent via-gold to-transparent shadow-[0_0_10px_var(--gold)]" initial={{ top: '6%' }} animate={{ top: ['6%', '92%', '6%'] }} transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }} />}
        {expired && <div className="absolute inset-0 grid place-items-center text-center"><div><p className="text-[14px] font-semibold">Code expired</p><button onClick={onRefresh} className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-medium text-bg"><RefreshCw size={13} />New code</button></div></div>}
      </div>
      <p className="mt-3 text-center text-[13px] font-medium">Scan with the other device’s camera</p>
      <p className="m-meta text-center" aria-live="off">{expired ? 'This code can no longer be used.' : left !== null ? `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · works once` : 'Works once'}</p>
      {!expired && <div className="mt-3 flex justify-center gap-2"><Button size="sm" onClick={onCopy} icon={copied ? <Check size={13} /> : <Copy size={13} />}>{copied ? 'Copied' : 'Copy link'}</Button><Button size="sm" variant="ghost" onClick={onRefresh} icon={<RefreshCw size={13} />}>Refresh</Button></div>}
    </div>
  )
}
