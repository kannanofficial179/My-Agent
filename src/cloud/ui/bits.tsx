import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AudioLines, CloudUpload, FileText, ListX, Film, Image as Picture, Play } from 'lucide-react'
import { cx } from '@/components/ui'
import { clock } from '../logic'
import { srcOf } from '../media'
import type { CloudFile } from '../types'

export const KindIcon = ({ f, size = 26 }: { f: Pick<CloudFile, 'kind' | 'mime'>; size?: number }) => { const I = f.kind === 'photo' ? Picture : f.kind === 'video' ? Film : f.mime.startsWith('audio/') ? AudioLines : FileText; return <I size={size} strokeWidth={1.5} /> }

/** Fetched only once it is near the screen, and only ever the small picture. */
export function Thumb({ f, className, plain }: { f: CloudFile; className?: string; plain?: boolean }) {
  const box = useRef<HTMLDivElement>(null), [src, setSrc] = useState(''), [shown, setShown] = useState(false), [bad, setBad] = useState(false)
  useEffect(() => {
    setSrc(''); setShown(false); setBad(false); if (!f.thumbPath || !box.current) return
    let on = true
    const see = new IntersectionObserver((e) => { if (!e.some((x) => x.isIntersecting)) return; see.disconnect(); srcOf(f.thumbPath!).then((u) => { if (on) setSrc(u) }, () => { if (on) setBad(true) }) }, { rootMargin: '400px' })
    see.observe(box.current); return () => { on = false; see.disconnect() }
  }, [f.thumbPath])
  const waiting = !!f.thumbPath && !shown && !bad
  return (
    <div ref={box} className={cx('relative overflow-hidden bg-surface-2', className)}>
      {waiting && <div className="cloud-skeleton absolute inset-0" />}
      {(!f.thumbPath || bad) && <div className="absolute inset-0 grid place-items-center text-muted"><KindIcon f={f} /></div>}
      {src && !bad && <img src={src} alt="" draggable={false} decoding="async" onLoad={() => setShown(true)} onError={() => setBad(true)} className={cx('absolute inset-0 h-full w-full object-cover transition-opacity duration-300', shown ? 'opacity-100' : 'opacity-0')} />}
      {f.kind === 'video' && !plain && <>
        <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white"><Play size={10} fill="currentColor" />{f.duration ? clock(f.duration) : 'Video'}</span>
        {f.position > 0 && !!f.duration && <span className="absolute inset-x-0 bottom-0 h-[3px] bg-black/30"><span className="block h-full bg-[#e0b36a]" style={{ width: `${Math.min(100, (f.position / f.duration) * 100)}%` }} /></span>}
      </>}
    </div>
  )
}

/** What the viewers offer for a file that is only on this device. */
export interface LocalActs { upload: (f: CloudFile) => void; remove: (f: CloudFile) => void }
export function LocalBar({ f, acts }: { f: CloudFile; acts: LocalActs }) {
  return <><button type="button" onClick={() => acts.upload(f)} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-white/15 px-3.5 text-[13px] font-medium transition hover:bg-white/25"><CloudUpload size={16} />Upload to Cloud</button><Dark label="Remove from this list" onClick={() => acts.remove(f)}><ListX size={18} /></Dark></>
}

/** A round button for the dark viewers. */
export function Dark({ label, onClick, children, on, className, disabled }: { label: string; onClick: () => void; children: ReactNode; on?: boolean; className?: string; disabled?: boolean }) {
  return <button type="button" aria-label={label} title={label} aria-pressed={on} disabled={disabled} onClick={(e) => { e.stopPropagation(); onClick() }} className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-full text-white/90 transition hover:bg-white/15 hover:text-white active:scale-95 disabled:opacity-30', on && 'text-[#e9bd74]', className)}>{children}</button>
}
