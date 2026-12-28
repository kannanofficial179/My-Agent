import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Download, Pencil, Plus, Trash2, X } from 'lucide-react'
import type { Video } from '@/db/types'
import { bytes, clock, formatOf } from '@/cloud/logic'
import type { Data } from '@/pages/Streaming'
import * as lib from '../library'
import { cannotPlay, isYouTube, NOT_SUPPORTED, PLACE, placeOf } from '../source'
import { openSheet } from '../sheets'
import { PlayButton, Quiet, useCopy, useInCloud } from './bits'
import { askDeleteCopy, share, STATE } from './Downloads'
import { PickAgain, sizeOf, startSave } from './SaveTo'

const field = 'mt-1 w-full rounded-md border border-line bg-bg px-3 py-2 text-sm'
/** Everything really known about one video. What isn't known is left out; nothing is looked up or guessed. */
export function Details({ v, data, onClose, onPlay }: { v: Video; data: Data; onClose: () => void; onPlay: (id: string, fromCollection?: string) => void }) {
  const copy = useCopy(v.id), cloud = useInCloud(v), [edit, setEdit] = useState(false), box = useRef<HTMLDivElement>(null), entry = data.history.find((h) => h.videoId === v.id), pc = lib.percent(entry)
  const close = useRef(onClose); close.current = onClose
  useEffect(() => { box.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key) }, [])
  const listed = lib.inMyList(data.collections, v.id), stop = cannotPlay(v, copy), size = sizeOf(v) || copy?.size || 0, yt = isYouTube(v), done = copy?.status === 'completed'
  const inside = data.collections.filter((c) => c.name !== lib.MY_LIST && c.items.some((i) => i.videoId === v.id)), serial = inside.find((c) => c.type === 'serial'), byId = new Map(data.videos.map((x) => [x.id, x])), here = serial?.items.find((i) => i.videoId === v.id)
  const line = [v.year, v.durationSec ? clock(v.durationSec) : '', v.genre, v.language, here && [here.season && `Season ${here.season}`, here.episode && `Episode ${here.episode}`].filter(Boolean).join(', '), v.file?.height ? `${v.file.height}p` : ''].filter(Boolean)
  const facts: [string, string][] = [['Source', yt ? `YouTube${v.channel ? ` · ${v.channel}` : ''}` : PLACE[placeOf(v, copy) ?? (v.source === 'cloud' ? 'cloud' : v.source === 'link' ? 'link' : 'file')]], ...(v.file ? [['File', `${v.file.name} · ${formatOf(v.file)}`] as [string, string]] : []), ...(size ? [['Size', bytes(size)] as [string, string]] : []), ['On this device', copy ? done ? `Yes, ${bytes(copy.size)}` : `${STATE[copy.status]}${copy.size ? ` · ${share(copy.got, copy.size)}%` : ''}` : yt ? NOT_SUPPORTED : 'No'], ...(yt ? [] : [['In My Cloud', cloud ? 'Yes' : 'No'] as [string, string]]),
    ...(entry ? [['Last watched', `${new Date(entry.lastWatchedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}${entry.device ? ` · ${entry.device}` : ''}`] as [string, string]] : []), ...(inside.length ? [['Collections', inside.map((c) => c.name).join(', ')] as [string, string]] : []), ...(v.origin ? [['Found on', v.origin.page.replace(/^https?:\/\/(?:www\.)?/, '').split('/')[0]], ['Permission', v.origin.licence]] as [string, string][] : []), ['Added', new Date(v.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })]]
  const text = (k: 'description' | 'genre' | 'language', value: string) => void lib.updateVideo(v.id, { [k]: value.trim().slice(0, k === 'description' ? 2000 : 60) || undefined })
  return createPortal(
    <div className="fixed inset-0 z-[65] overflow-y-auto bg-black/75" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Details of ${v.title}`} className="cine-in relative mx-auto min-h-full w-full max-w-[880px] overflow-hidden bg-bg text-ink outline-none sm:my-8 sm:min-h-0 sm:rounded-xl">
        <button aria-label="Close" onClick={onClose} className="absolute right-3 top-[max(12px,env(safe-area-inset-top))] z-10 grid h-10 w-10 place-items-center rounded-full bg-black/65 text-white"><X size={19} /></button>
        <div className="relative aspect-video max-h-[62vh] w-full overflow-hidden"><img src={yt ? lib.thumb(v).replace('mqdefault', 'hq720') : lib.thumb(v)} onError={(e) => { if (yt && e.currentTarget.src !== lib.thumb(v)) e.currentTarget.src = lib.thumb(v) }} alt="" className="h-full w-full object-cover" /><div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/20 to-transparent" /></div>
        <div className="relative -mt-14 px-5 pb-8 sm:px-9">
          <h2 className="break-words text-[26px] font-bold leading-tight tracking-tight sm:text-[34px]">{v.title}</h2>
          {line.length > 0 && <p className="mt-2 text-[14px] text-muted">{line.join(' · ')}</p>}
          {pc !== null && pc < 100 && entry && <div className="mt-3 max-w-sm"><div className="h-1 overflow-hidden rounded-full bg-surface-3"><div className="h-full bg-accent" style={{ width: `${pc}%` }} /></div><p className="mt-1 text-[12.5px] text-muted">{clock(entry.positionSec)} of {clock(entry.durationSec)}</p></div>}
          <div className="mt-4 flex flex-wrap gap-2">
            {!stop && <PlayButton onClick={() => onPlay(v.id)}>{pc !== null && pc < 100 && entry?.positionSec ? 'Resume Watching' : 'Watch Now'}</PlayButton>}
            {!yt && !done && <Quiet onClick={() => startSave(v, () => openSheet('save', v.id))}><Download size={18} />Download</Quiet>}
            <Quiet pressed={listed} onClick={() => void lib.setMyList(v.id, !listed)}>{listed ? <Check size={18} /> : <Plus size={18} />}My List</Quiet>
            {done && <Quiet onClick={() => void askDeleteCopy(copy)}><Trash2 size={17} />Delete copy</Quiet>}
            <Quiet label="Edit details" pressed={edit} onClick={() => setEdit(!edit)}><Pencil size={16} /></Quiet>
          </div>
          {stop && <div className="mt-3 text-sm text-warn"><p className="mb-2">{stop}</p>{v.source === 'file' && !cloud && <PickAgain v={v} />}</div>}
          {v.description && !edit && <p className="mt-5 max-w-[68ch] whitespace-pre-line text-[15px] leading-relaxed text-ink/90">{v.description}</p>}
          {edit && <div className="mt-5 grid gap-3 sm:grid-cols-3"><p className="text-[13px] text-muted sm:col-span-3">These are your own notes about the video. Hobbay never fills them in by itself.</p>
            <label className="text-sm sm:col-span-3">Description<textarea rows={3} defaultValue={v.description} onBlur={(e) => text('description', e.target.value)} className={field} /></label>
            <label className="text-sm">Year<input type="number" min={1888} max={2100} defaultValue={v.year} onBlur={(e) => { const y = Number(e.target.value); void lib.updateVideo(v.id, { year: y >= 1888 && y <= 2100 ? y : undefined }) }} className={field} /></label>
            <label className="text-sm">Genre<input defaultValue={v.genre} onBlur={(e) => text('genre', e.target.value)} className={field} /></label><label className="text-sm">Language<input defaultValue={v.language} onBlur={(e) => text('language', e.target.value)} className={field} /></label></div>}
          {serial && serial.items.length > 1 && <section className="mt-7"><h3 className="mb-2 text-[17px] font-semibold">Episodes of {serial.name}</h3><ol aria-label="Episodes">{serial.items.map((i, n) => { const x = byId.get(i.videoId); if (!x) return null; const e = data.history.find((h) => h.videoId === x.id), p = lib.percent(e); return <li key={x.id}><button aria-current={x.id === v.id} onClick={() => onPlay(x.id, serial.id)} className="flex w-full items-center gap-3 rounded-md p-2 text-left hover:bg-surface-2 aria-[current=true]:bg-surface-2"><span className="w-7 shrink-0 text-center text-[15px] tabular-nums text-muted">{i.episode ?? n + 1}</span><img src={lib.thumb(x)} alt="" className="h-12 w-[85px] shrink-0 rounded object-cover" /><span className="min-w-0"><span className="line-clamp-2 text-[14px] font-medium">{x.title}</span><span className="text-[12.5px] text-muted">{[i.season && `Season ${i.season}`, x.durationSec && clock(x.durationSec), p === 100 ? 'Watched' : p ? `${p}% watched` : ''].filter(Boolean).join(' · ')}</span></span></button></li> })}</ol></section>}
          <dl className="mt-7 grid gap-x-8 gap-y-2.5 text-[13.5px] sm:grid-cols-2">{facts.map(([k, x]) => <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 text-muted">{k}</dt><dd className="min-w-0 break-words">{x}</dd></div>)}</dl>
        </div>
      </div>
    </div>, document.body)
}
