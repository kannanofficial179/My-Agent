import { useEffect, useRef } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AlertCircle, ArrowDownToLine, Check, Pause, Play, RotateCw, X } from 'lucide-react'
import { Button, Empty, cx } from '@/components/ui'
import { cancelDownload, clearDownloads, downloading, retryDownload, useDownloads, type Download } from '../downloads'
import { bytes, left, plural } from '../logic'
import { active, cancelUpload, clearUploads, pauseUpload, resumeUpload, retryUpload, useUploads, type Upload, type UploadStatus } from '../uploads'
import { useApp } from '@/store/app'
import { KindIcon } from './bits'

export const SAYS: Record<UploadStatus, string> = { waiting: 'Waiting its turn', preparing: 'Preparing', uploading: 'Uploading', paused: 'Paused', finalising: 'Finalising', completed: 'Uploaded', failed: 'Failed', cancelled: 'Cancelled', interrupted: 'Interrupted' }
const DOWN: Record<Download['status'], string> = { waiting: 'Waiting its turn', downloading: 'Downloading', completed: 'Saved to your device', browser: 'Handed to your browser. Follow it in the browser’s own downloads.', failed: 'Failed', cancelled: 'Cancelled' }
export const share = (done: number, all: number) => (all ? Math.min(100, Math.floor((done / all) * 100)) : 0)

/** A ring that shows the measured share, then a tick or a mark. */
function Ring({ part, state }: { part: number; state: 'going' | 'done' | 'bad' | 'idle' }) {
  const calm = useReducedMotion(), R = 17, C = 2 * Math.PI * R
  return (
    <span className="relative grid h-11 w-11 shrink-0 place-items-center">
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden><circle cx="22" cy="22" r={R} fill="none" strokeWidth="3.5" stroke="var(--surface-3)" />{state !== 'idle' && <circle cx="22" cy="22" r={R} fill="none" strokeWidth="3.5" strokeLinecap="round" stroke={`var(--${state === 'bad' ? 'bad' : state === 'done' ? 'good' : 'gold'})`} strokeDasharray={C} strokeDashoffset={C * (1 - (state === 'done' ? 1 : part / 100))} style={{ transition: calm ? 'none' : 'stroke-dashoffset .25s linear' }} />}</svg>
      {state === 'done' ? <motion.span initial={calm ? false : { scale: 0.3 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 20 }} className="text-good"><Check size={18} strokeWidth={2.5} /></motion.span> : state === 'bad' ? <motion.span initial={calm ? false : { x: 0 }} animate={calm ? undefined : { x: [0, -3, 3, -2, 0] }} className="text-bad"><AlertCircle size={18} /></motion.span> : <span className="text-[11px] font-semibold tabular-nums">{part}%</span>}
    </span>
  )
}
const Small = ({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) => <button type="button" aria-label={label} title={label} onClick={onClick} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink">{children}</button>

function Row({ u }: { u: Upload }) {
  const again = useRef<HTMLInputElement>(null), notify = useApp((s) => s.notify), p = u.status === 'completed' ? 100 : share(u.sent, u.size)
  const moving = u.status === 'uploading' || u.status === 'paused'
  const line = u.status === 'failed' ? u.error : u.status === 'interrupted' ? 'The page was closed before this finished. Pick the file again to send it.' : moving ? `${p}% uploaded · ${bytes(u.sent)} / ${bytes(u.size)}` : `${SAYS[u.status]} · ${bytes(u.size)}`
  const more = u.status === 'paused' ? 'Paused' : u.status === 'uploading' ? [u.speed ? `${bytes(u.speed)}/s` : '', u.eta !== null ? left(u.eta) : ''].filter(Boolean).join(' · ') : ''
  return (
    <motion.li layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} data-testid="upload-row" data-status={u.status} className="flex items-center gap-3 py-2.5">
      <Ring part={p} state={u.status === 'completed' ? 'done' : u.status === 'failed' || u.status === 'interrupted' ? 'bad' : active(u) ? 'going' : 'idle'} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[13.5px] font-medium"><span className="shrink-0 text-muted"><KindIcon f={u} size={14} /></span><span className="truncate">{u.name}</span></div>
        <div className={cx('text-[12.5px] tabular-nums', u.status === 'failed' ? 'text-bad' : 'text-muted')}>{line}</div>
        {more && <div className="text-[12px] tabular-nums text-muted">{more}</div>}
      </div>
      {u.status === 'uploading' && <Small label={`Pause ${u.name}`} onClick={() => pauseUpload(u.id)}><Pause size={16} /></Small>}
      {u.status === 'paused' && <Small label={`Resume ${u.name}`} onClick={() => resumeUpload(u.id)}><Play size={16} /></Small>}
      {['failed', 'cancelled'].includes(u.status) && !u.refused && <Small label={`Try ${u.name} again`} onClick={() => { retryUpload(u.id) }}><RotateCw size={16} /></Small>}
      {u.needsFile && <><Button size="sm" onClick={() => again.current?.click()}>Pick file</Button><input ref={again} type="file" hidden aria-label={`Pick ${u.name} again`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const no = retryUpload(u.id, f); if (no) notify({ title: no, kind: 'warn' }) }} /></>}
      {active(u) ? u.status !== 'finalising' && <Small label={`Cancel ${u.name}`} onClick={() => cancelUpload(u.id)}><X size={16} /></Small> : <Small label={`Remove ${u.name} from the list`} onClick={() => clearUploads(u.id)}><X size={16} /></Small>}
    </motion.li>
  )
}
function DownRow({ d }: { d: Download }) {
  const p = d.status === 'completed' ? 100 : share(d.got, d.file.size), on = d.status === 'downloading'
  return (
    <li data-testid="download-row" data-status={d.status} className="flex items-center gap-3 py-2.5">
      {d.status === 'browser' ? <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-2 text-accent"><ArrowDownToLine size={18} /></span> : <Ring part={p} state={d.status === 'completed' ? 'done' : d.status === 'failed' ? 'bad' : downloading(d) ? 'going' : 'idle'} />}
      <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-medium">{d.file.name}</div><div className={cx('text-[12.5px] tabular-nums', d.status === 'failed' ? 'text-bad' : 'text-muted')}>{on ? `${p}% downloaded · ${bytes(d.got)} / ${bytes(d.file.size)}` : d.status === 'failed' ? d.error : DOWN[d.status]}</div>{on && !!d.speed && <div className="text-[12px] tabular-nums text-muted">{bytes(d.speed)}/s{d.eta !== null ? ` · ${left(d.eta)}` : ''}</div>}</div>
      {downloading(d) && <Small label={`Cancel download of ${d.file.name}`} onClick={() => cancelDownload(d.id)}><X size={16} /></Small>}
      {['failed', 'cancelled'].includes(d.status) && <Small label={`Download ${d.file.name} again`} onClick={() => void retryDownload(d)}><RotateCw size={16} /></Small>}
    </li>
  )
}

/** What is being sent and saved. `compact` is the card above the files; it goes away once everything in it has been cleared. */
export function Transfers({ compact }: { compact?: boolean }) {
  const ups = useUploads((s) => s.list), downs = useDownloads((s) => s.list), counted = ups.filter((u) => !u.refused && !['cancelled', 'interrupted'].includes(u.status))
  const all = counted.reduce((n, u) => n + u.size, 0), sent = counted.reduce((n, u) => n + (u.status === 'completed' ? u.size : u.sent), 0), done = counted.filter((u) => u.status === 'completed').length, busy = counted.some(active), calm = useReducedMotion()
  // a clean finish doesn't need clearing by hand
  const tidy = compact && !!ups.length && ups.every((u) => u.status === 'completed') && !downs.some(downloading)
  useEffect(() => { if (!tidy) return; const t = setTimeout(() => { clearUploads() }, 8000); return () => clearTimeout(t) }, [tidy])
  if (!ups.length && !downs.length) return compact ? null : <Empty icon={<ArrowDownToLine size={26} />} title="Nothing is moving">Uploads and downloads you start show their progress here.</Empty>
  return (
    <section aria-label="Uploads and downloads" data-testid="transfers" className={cx(compact && 'card p-4')}>
      {!!ups.length && <>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold" aria-live="polite">{busy ? `Uploading ${plural(counted.length, 'file')}` : done === counted.length && done ? `${plural(done, 'file')} uploaded` : 'Uploads'}</h2>
          {!busy && <button onClick={() => clearUploads()} className="text-[13px] font-medium text-accent hover:underline">Clear</button>}
        </div>
        {counted.length > 1 && <div className="mt-1.5" data-testid="upload-total"><div className="mb-1.5 text-[12.5px] tabular-nums text-muted">{share(sent, all)}% of everything · {bytes(sent)} / {bytes(all)} · {done} of {counted.length} done</div><div role="progressbar" aria-label="All uploads" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share(sent, all)} className="h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-gold" style={{ width: `${share(sent, all)}%`, transition: calm ? 'none' : 'width .25s linear' }} /></div></div>}
        <ul className={cx('divide-y divide-line', compact && 'max-h-56 overflow-auto')}><AnimatePresence initial={false}>{ups.map((u) => <Row key={u.id} u={u} />)}</AnimatePresence></ul>
      </>}
      {!!downs.length && <div className={cx(!!ups.length && 'mt-4')}>
        <div className="flex items-center justify-between gap-3"><h2 className="text-[15px] font-semibold">Downloads</h2>{!downs.some(downloading) && <button onClick={clearDownloads} className="text-[13px] font-medium text-accent hover:underline">Clear</button>}</div>
        <ul className={cx('divide-y divide-line', compact && 'max-h-56 overflow-auto')}>{downs.map((d) => <DownRow key={d.id} d={d} />)}</ul>
      </div>}
    </section>
  )
}
