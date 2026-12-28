import { useEffect, useRef, useState } from 'react'
import { Cloud, Info, Pause, Play, RotateCw, Smartphone, Trash2, X } from 'lucide-react'
import type { OfflineStatus, OfflineVideo, Video } from '@/db/types'
import { askConfirm } from '@/components/Dialogs'
import { Empty } from '@/components/ui'
import { useApp } from '@/store/app'
import { bytes, left } from '@/cloud/logic'
import { active, cancelUpload, clearUploads, pauseUpload, resumeUpload, retryUpload, useUploads, type Upload, type UploadStatus } from '@/cloud/uploads'
import type { Data } from '@/pages/Streaming'
import { arrived, busy, cancelDownload, deleteCopy, pauseDownload, resumeDownload, useOffline } from '../downloads'
import * as lib from '../library'
import { blobOf, space, type Space } from '../offline'
import { mine, pickedFile } from '../source'
import { openSheet } from '../sheets'

export const STATE: Record<OfflineStatus, string> = { waiting: 'Waiting', preparing: 'Preparing', downloading: 'Downloading', paused: 'Paused', resuming: 'Resuming', checking: 'Checking the copy', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled', nospace: 'Storage unavailable' }
const WHY = { browser: 'It needs the live browser on this computer. Turn it on in Browser and this carries on by itself.', you: '', network: 'Waiting for the internet. It carries on by itself.', wifi: 'Waiting for Wi‑Fi.', closed: 'It stopped when Hobbay was closed.', file: 'Hobbay was closed, so choose the file again to finish.' }
const UP: Record<UploadStatus, string> = { waiting: 'Waiting', preparing: 'Preparing', uploading: 'Uploading', paused: 'Paused', finalising: 'Finishing', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled', interrupted: 'Interrupted' }
export const share = (got: number, size: number) => (size ? Math.floor((got / size) * 100) : null)
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Asks, saying exactly what goes and what stays. */
export async function askDeleteCopy(r: OfflineVideo): Promise<boolean> {
  if (!await askConfirm(`Delete the downloaded copy of “${r.title}”?`, { body: `This frees ${bytes(r.got)} on this device. ${r.from === 'cloud' ? 'The video stays in My Cloud.' : r.from === 'file' ? 'Your original file is not touched.' : 'The video at its link is not touched.'}`, yes: 'Delete copy', danger: true })) return false
  await deleteCopy(r.id); useApp.getState().notify({ title: 'Downloaded copy deleted', kind: 'success' }); return true
}

const Act = ({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) => <button aria-label={label} title={label} onClick={onClick} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink transition hover:bg-surface-3 active:scale-95">{children}</button>
function Line({ v, title, art, line, status, pc, error, children }: { v?: Video; title: string; art?: string; line: React.ReactNode; status: string; pc: number | null; error?: string; children: React.ReactNode }) {
  return (
    <li data-testid="download-row" data-status={status} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg p-2 hover:bg-surface-2/60">
      <img src={v ? lib.thumb(v) : art ?? lib.thumb({ youtubeVideoId: '' })} alt="" className="h-[63px] w-28 shrink-0 rounded-md object-cover" />
      <div className="min-w-0 flex-1 basis-40"><div className="line-clamp-2 break-words text-[14.5px] font-medium">{title}</div><div className="mt-0.5 text-[12.5px] tabular-nums text-muted">{line}</div>{error && <p role="alert" className="mt-0.5 text-[12.5px] text-bad">{error}</p>}
        {pc !== null && <div role="progressbar" aria-label={`Progress of ${title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pc} className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-3"><div className="h-full bg-accent" style={{ width: `${pc}%` }} /></div>}</div>
      <div className="ml-auto flex shrink-0">{children}</div>
    </li>
  )
}

function Copy({ r, v, onPlay }: { r: OfflineVideo; v?: Video; onPlay: (id: string) => void }) {
  const now = useOffline((s) => s.live[r.id]), pick = useRef<HTMLInputElement>(null), [note, setNote] = useState('')
  const pc = r.status === 'checking' ? share(now?.checked ?? 0, r.size) : share(arrived(r), r.size), going = busy(r)
  const carry = () => { if (r.from === 'file' && !pickedFile(r.id)) pick.current?.click(); else void resumeDownload(r.id).then((e) => setNote(e ?? '')) }
  const line = <><span className="font-medium text-ink">{STATE[r.status]}</span>{r.status === 'completed' ? <> · {bytes(r.size)} · This device · {day(r.doneAt ?? r.at)} · Available offline</> : <>{r.status !== 'cancelled' && <> · {bytes(arrived(r))}{r.size ? ` of ${bytes(r.size)}` : ''}{pc !== null ? ` · ${pc}%` : ''}</>} · This device{now?.speed ? ` · ${bytes(now.speed)}/s` : ''}{now?.eta ? ` · ${left(now.eta)}` : ''} · {day(r.at)}</>}{r.status === 'paused' && r.why && WHY[r.why] && <span className="block">{WHY[r.why]}</span>}{r.status === 'completed' && r.opens === false && <span className="block text-warn">Stored in full, but this browser can’t play this kind of video.</span>}</>
  return (
    <Line v={v} title={v?.title ?? r.title} art={r.art} status={r.status} pc={r.status === 'completed' || r.status === 'cancelled' ? null : pc} error={note || r.error} line={line}>
      {r.status === 'completed' ? <Act label={`Play ${r.title} offline`} onClick={() => onPlay(r.id)}><Play size={18} fill="currentColor" /></Act>
        : going ? r.status !== 'checking' && <Act label={`Pause ${r.title}`} onClick={() => void pauseDownload(r.id)}><Pause size={18} fill="currentColor" /></Act>
          : <Act label={`${r.status === 'paused' ? 'Resume' : 'Retry'} ${r.title}`} onClick={carry}>{r.status === 'paused' ? <Play size={18} /> : <RotateCw size={17} />}</Act>}
      {v && <Act label={`Details of ${r.title}`} onClick={() => openSheet('details', v.id)}><Info size={18} /></Act>}
      {r.status === 'completed' ? <Act label={`Delete the downloaded copy of ${r.title}`} onClick={() => void askDeleteCopy(r)}><Trash2 size={17} /></Act> : r.status === 'cancelled' ? <Act label={`Take ${r.title} off the list`} onClick={() => void deleteCopy(r.id)}><X size={18} /></Act> : <Act label={`Cancel ${r.title}`} onClick={() => void cancelDownload(r.id)}><X size={18} /></Act>}
      <input ref={pick} type="file" accept="video/*,.mkv" aria-label={`Choose ${r.name} again`} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void resumeDownload(r.id, f).then((x) => setNote(x ?? '')) }} />
    </Line>
  )
}

function Sent({ u, v }: { u: Upload; v: Video }) {
  const copy = useOffline((s) => s.list.find((r) => r.id === v.id && r.status === 'completed')), pick = useRef<HTMLInputElement>(null), [note, setNote] = useState(''), pc = share(u.sent, u.size)
  const again = async () => { const f = pickedFile(v.id) ?? (copy ? new File([await blobOf(copy)], copy.name, { type: copy.mime, lastModified: copy.modifiedAt }) : undefined); if (!f && u.needsFile) pick.current?.click(); else setNote(retryUpload(u.id, f) ?? '') }
  return (
    <Line v={v} title={v.title} status={u.status} pc={u.status === 'completed' || u.status === 'cancelled' ? null : pc} error={note || u.error} line={<><span className="font-medium text-ink">{UP[u.status]}</span> · {u.status === 'completed' ? bytes(u.size) : `${bytes(u.sent)} of ${bytes(u.size)}${pc !== null ? ` · ${pc}%` : ''}`} · My Cloud{u.speed ? ` · ${bytes(u.speed)}/s` : ''}{u.eta ? ` · ${left(u.eta)}` : ''} · {day(u.at)}{u.needsFile && <span className="block">Hobbay was closed, so the file is needed again to finish.</span>}</>}>
      {u.status === 'uploading' && <Act label={`Pause sending ${v.title}`} onClick={() => pauseUpload(u.id)}><Pause size={18} fill="currentColor" /></Act>}
      {u.status === 'paused' && <Act label={`Resume sending ${v.title}`} onClick={() => resumeUpload(u.id)}><Play size={18} /></Act>}
      {['failed', 'cancelled', 'interrupted'].includes(u.status) && !u.refused && <Act label={`Retry sending ${v.title}`} onClick={() => void again()}><RotateCw size={17} /></Act>}
      {active(u) && u.status !== 'finalising' ? <Act label={`Cancel sending ${v.title}`} onClick={() => cancelUpload(u.id)}><X size={18} /></Act> : !active(u) && <Act label={`Take ${v.title} off the list`} onClick={() => clearUploads(u.id)}><X size={18} /></Act>}
      <input ref={pick} type="file" accept="video/*,.mkv" aria-label={`Choose ${u.name} again`} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setNote(retryUpload(u.id, f) ?? '') }} />
    </Line>
  )
}

/** Space: what the browser itself reports, and what the downloads really take. */
export function SpaceLine() {
  const list = useOffline((s) => s.list), got = list.filter(mine).reduce((n, r) => n + r.got, 0), done = list.filter((r) => r.status === 'completed' && mine(r)).length, [room, setRoom] = useState<Space | null>(null)
  useEffect(() => { void space().then(setRoom) }, [done])
  return <div data-testid="space" className="mb-5 text-[13.5px] text-muted"><p><span className="font-medium text-ink">{bytes(got)}</span> of videos on this device{room?.free != null ? ` · the browser offers up to ${bytes(room.free)} more` : ''}</p>{!!got && room && <p className="mt-0.5 flex items-center gap-1.5"><Smartphone size={13} className="shrink-0" />{room.kept ? 'The browser has agreed not to clear these by itself.' : 'The browser may clear these if the device runs very low on space. Installing Hobbay makes that less likely.'}</p>}</div>
}

export function Downloads({ data, onPlay }: { data: Data; onPlay: (id: string) => void }) {
  const list = useOffline((s) => s.list).filter(mine), sends = useUploads((s) => s.list), byId = new Map(data.videos.map((v) => [v.id, v]))
  const ups = sends.map((u) => ({ u, v: data.videos.find((v) => v.cloudId === u.id && v.source !== 'cloud') })).filter((x): x is { u: Upload; v: Video } => !!x.v)
  const open = list.filter((r) => r.status !== 'completed'), done = list.filter((r) => r.status === 'completed')
  if (!list.length && !ups.length) return <Empty icon={<Cloud size={26} />} title="Nothing downloaded yet">Add a video of your own, then choose Download from its ⋯ menu. YouTube videos can only be watched online.</Empty>
  return (
    <div>
      <SpaceLine />
      {(open.length > 0 || ups.length > 0) && <section className="mb-6"><h3 className="mb-1 text-[15px] font-semibold">In progress</h3><ul aria-label="In progress">{open.map((r) => <Copy key={r.id} r={r} v={byId.get(r.id)} onPlay={onPlay} />)}{ups.map((x) => <Sent key={x.u.id} {...x} />)}</ul></section>}
      {done.length > 0 && <section><h3 className="mb-1 text-[15px] font-semibold">On this device</h3><ul aria-label="On this device">{done.map((r) => <Copy key={r.id} r={r} v={byId.get(r.id)} onPlay={onPlay} />)}</ul></section>}
    </div>
  )
}
