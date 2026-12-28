import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera as Cam, Images, RotateCcw, SwitchCamera } from 'lucide-react'
import { Button } from '@/components/ui'
import { Notice } from './parts'

const WHY: Record<string, string> = { NotAllowedError: 'The camera isn’t allowed for this site. You can allow it in your browser’s site settings, or choose a photo instead.', NotFoundError: 'No camera was found on this device. Choose a photo instead.', NotReadableError: 'Another app is using the camera. Close it and try again, or choose a photo instead.' }
/** Opened only after a tap; every track is stopped when a picture is taken, when it is closed, and when the page goes away. */
export function useCamera(start: boolean) {
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), turn = useRef(0), [on, setOn] = useState(false), [error, setError] = useState(''), [facing, setFacing] = useState<'environment' | 'user'>('environment'), [many, setMany] = useState(false)
  const stop = useCallback(() => { turn.current++; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; if (video.current) video.current.srcObject = null; setOn(false) }, [])
  const open = useCallback(async (face: 'environment' | 'user') => {
    stop(); setError(''); const mine = turn.current
    if (!navigator.mediaDevices?.getUserMedia) { setError('This browser can’t open the camera here. Choose a photo instead.'); return }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: face }, width: { ideal: 1920 } }, audio: false })
      if (mine !== turn.current) { s.getTracks().forEach((t) => t.stop()); return }
      stream.current = s; setFacing(face); s.getVideoTracks()[0]?.addEventListener('ended', () => { if (stream.current === s) { stop(); setError('The camera was switched off. Open it again or choose a photo.') } })
      const v = video.current; if (v) { v.srcObject = s; await v.play().catch(() => {}) } setOn(true)
      setMany((await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput').length > 1)
    } catch (e) { if (mine === turn.current) setError(WHY[(e as { name?: string }).name ?? ''] ?? 'The camera couldn’t be started. Choose a photo instead.') }
  }, [stop])
  useEffect(() => { if (start) void open('environment'); const hide = () => { if (document.hidden) stop() }; document.addEventListener('visibilitychange', hide); return () => { document.removeEventListener('visibilitychange', hide); stop() } }, [start, open, stop])
  return { video, on, error, facing, many, open, stop }
}

export function Camera({ onShot, onGallery, onClose }: { onShot: (b: Blob) => void | Promise<void>; onGallery: () => void; onClose: () => void }) {
  const c = useCamera(true), [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])
  const take = () => {
    const v = c.video.current; if (!v?.videoWidth) return; const x = document.createElement('canvas'); x.width = v.videoWidth; x.height = v.videoHeight; x.getContext('2d')?.drawImage(v, 0, 0)
    x.toBlob((b) => { if (!b) return; setShot({ blob: b, url: URL.createObjectURL(b) }); c.stop() }, 'image/jpeg', 0.92)
  }
  return (
    <div data-testid="meal-camera">
      <div className="relative aspect-[3/4] max-h-[56dvh] w-full overflow-hidden rounded-3xl bg-black sm:aspect-[4/3]">
        <video ref={c.video} muted playsInline aria-label="Camera view" className={`h-full w-full object-cover ${shot || c.error ? 'hidden' : ''} ${c.facing === 'user' ? '-scale-x-100' : ''}`} />
        {shot && <img src={shot.url} alt="The photo you just took" className="h-full w-full object-contain" />}
        {!shot && !c.error && <div aria-hidden className="pointer-events-none absolute inset-[9%] rounded-[28px] border-2 border-white/60" />}
        {!shot && !c.error && <p className="absolute inset-x-0 bottom-3 text-center text-[13px] font-medium text-white [text-shadow:0_1px_4px_rgba(0,0,0,.7)]">{c.on ? 'Fit the whole plate in the frame' : 'Opening the camera…'}</p>}
        {c.error && !shot && <div className="grid h-full place-content-center gap-4 p-6 text-center text-white"><p role="alert" className="max-w-xs text-[14px]">{c.error}</p></div>}
      </div>
      <div className="mt-4 flex items-center justify-center gap-3 sm:gap-5">
        {shot ? <><Button size="lg" onClick={() => { setShot(null); void c.open(c.facing) }} icon={<RotateCcw size={17} />}>Retake</Button><Button size="lg" variant="primary" disabled={busy} onClick={async () => { setBusy(true); try { await onShot(shot.blob) } finally { setBusy(false) } }}>Use photo</Button></>
          : c.error ? <><Button size="lg" variant="primary" onClick={onGallery} icon={<Images size={17} />}>Choose a photo</Button><Button size="lg" onClick={() => void c.open(c.facing)}>Try again</Button></>
          : <><Button size="lg" onClick={onGallery} aria-label="Choose a photo instead" className="!px-0 h-14 w-14 shrink-0" icon={<Images size={20} />} />
            <button type="button" aria-label="Take the photo" disabled={!c.on} onClick={take} className="grid h-[68px] w-[68px] place-items-center rounded-full border-4 border-accent/50 bg-accent text-white transition active:scale-95 disabled:opacity-40"><Cam size={26} /></button>
            <Button size="lg" disabled={!c.on} onClick={() => void c.open(c.facing === 'user' ? 'environment' : 'user')} aria-label={c.facing === 'user' ? 'Use the back camera' : 'Use the front camera'} className="!px-0 h-14 w-14 shrink-0" icon={<SwitchCamera size={20} />} /></>}
      </div>
      <Notice className="mt-4">The photo stays on this device unless you agree to have it read by your AI service.</Notice>
      <div className="mt-2 text-center"><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
    </div>
  )
}
