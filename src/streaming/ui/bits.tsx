import './cine.css'
import { useEffect, type ReactNode } from 'react'
import { Cloud, Download, MoreHorizontal, Play } from 'lucide-react'
import type { Video, WatchEntry } from '@/db/types'
import { cx } from '@/components/ui'
import { clock } from '@/cloud/logic'
import { useCloud } from '@/cloud/store'
import * as lib from '../library'
import { useOffline } from '../downloads'
import { openSheet } from '../sheets'
import { mine } from '../source'

let rooms = 0
/** Darkens the room while a Streaming page is open, and has the player at hand should the internet go away. */
export function useCinema() { useEffect(() => { void import('../VideoStage').catch(() => undefined); rooms++; document.documentElement.dataset.cinema = ''; return () => { if (--rooms === 0) delete document.documentElement.dataset.cinema } }, []) }

export const useCopy = (id: string) => useOffline((s) => s.list.find((r) => r.id === id && mine(r)))
export const useInCloud = (v: Video) => useCloud((s) => !!v.cloudId && s.files.some((f) => f.id === v.cloudId && !f.trashedAt))
/** Small signs: really stored on this device, really in the cloud. */
export function Where({ v, className }: { v: Video; className?: string }) {
  const copy = useCopy(v.id), cloud = useInCloud(v); if (copy?.status !== 'completed' && !cloud) return null
  return <span className={cx('flex gap-1', className)}>{copy?.status === 'completed' && <span title="On this device" aria-label="On this device" role="img" className="grid h-5 w-5 place-items-center rounded bg-black/70 text-white"><Download size={12} strokeWidth={2.4} /></span>}{cloud && <span title="In My Cloud" aria-label="In My Cloud" role="img" className="grid h-5 w-5 place-items-center rounded bg-black/70 text-white"><Cloud size={12} strokeWidth={2.4} /></span>}</span>
}

export function VideoCard({ v, entry, onOpen }: { v: Video; entry?: WatchEntry; onOpen: () => void }) {
  const pc = lib.percent(entry)
  return (
    <div className="cine-card min-w-0">
      <div className="cine-art relative overflow-hidden rounded-md">
        <button onClick={onOpen} aria-label={`Open ${v.title}`} className="relative block aspect-video w-full overflow-hidden rounded-md bg-surface-2 transition active:scale-[0.98]">
          <img src={lib.thumb(v)} alt="" loading="lazy" className="h-full w-full object-cover" />
          {!!v.durationSec && <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white">{clock(v.durationSec)}</span>}
          {pc !== null && <span className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25"><span className="block h-full bg-accent" style={{ width: `${pc}%` }} /></span>}
        </button>
        <Where v={v} className="pointer-events-none absolute left-1.5 top-1.5" />
      </div>
      <div className="mt-1.5 flex items-start gap-1">
        <div className="min-w-0 flex-1"><div className="line-clamp-2 break-words text-[13.5px] font-medium leading-snug">{v.title}</div><div className="truncate text-[12px] text-muted">{pc === 100 ? 'Watched' : entry?.positionSec ? `At ${clock(entry.positionSec)}` : v.channel ?? ''}</div></div>
        <button onClick={() => openSheet('menu', v.id)} aria-label={`Options for ${v.title}`} className="-mr-1.5 -mt-1.5 shrink-0 rounded-full p-2.5 text-muted hover:bg-surface-2 hover:text-ink"><MoreHorizontal size={16} /></button>
      </div>
    </div>
  )
}
export const Row = ({ title, children }: { title: string; children: ReactNode }) => <section className="mb-6"><h2 className="mb-1 text-[17px] font-semibold tracking-tight sm:text-[19px]">{title}</h2><div className="cine-row">{children}</div></section>

/** The main button of a video: white on the dark page, so it is the first thing seen. */
export const PlayButton = ({ children, onClick, className }: { children: ReactNode; onClick: () => void; className?: string }) => <button onClick={onClick} className={cx('inline-flex h-11 items-center gap-2 rounded-md bg-white px-5 text-[15px] font-semibold text-black transition hover:bg-white/85 active:scale-[0.98]', className)}><Play size={18} fill="currentColor" />{children}</button>
export const Quiet = ({ children, onClick, label, pressed, disabled }: { children: ReactNode; onClick: () => void; label?: string; pressed?: boolean; disabled?: boolean }) => <button onClick={onClick} aria-label={label} aria-pressed={pressed} disabled={disabled} className="inline-flex h-11 items-center gap-2 rounded-md bg-white/15 px-4 text-[15px] font-medium text-white transition hover:bg-white/25 active:scale-[0.98] disabled:opacity-40">{children}</button>
