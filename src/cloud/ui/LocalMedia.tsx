import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { Check, CloudUpload, FolderOpen, Search, Smartphone, X } from 'lucide-react'
import { Button, Empty, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { addLocal, GONE, readable, release, removeLocal, setUpload, useLocal, type LocalItem } from '../local'
import { bytes, plural } from '../logic'
import { useCloudLibrary } from '../store'
import type { CloudFile } from '../types'
import { active, useUploads } from '../uploads'
import { Thumb } from './bits'
import { PhotoViewer } from './PhotoViewer'
import { share, Transfers } from './Transfers'
import { UploadDialog } from './UploadDialog'
import { VideoPlayer } from './VideoPlayer'

/** Photos and videos of this device. Works without a connection; nothing leaves the device until “Upload to Cloud” is pressed and confirmed. */
export function LocalMedia() {
  const list = useLocal((s) => s.list), cloud = useCloudLibrary(), ups = useUploads((s) => s.list), notify = useApp((s) => s.notify), nav = useNavigate(), calm = useReducedMotion(), [q, setQ] = useSearchParams()
  const [sel, setSel] = useState<Set<string>>(new Set()), [send, setSend] = useState<LocalItem[] | null>(null), [over, setOver] = useState(false), [text, setText] = useState(''), [kind, setKind] = useState('any'), [count, setCount] = useState(60)
  const input = useRef<HTMLInputElement>(null), end = useRef<HTMLDivElement>(null), came = useRef(false)
  const shown = useMemo(() => list.filter((x) => (kind === 'any' || x.media.kind === kind) && x.media.name.toLowerCase().includes(text.trim().toLowerCase())), [list, kind, text]), chosen = list.filter((x) => sel.has(x.media.id))
  useEffect(() => { const el = end.current; if (!el || count >= shown.length) return; const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setCount((n) => n + 60) }, { rootMargin: '900px' }); o.observe(el); return () => o.disconnect() }, [count, shown.length])

  const add = (files: FileList | File[] | null) => { const l = [...(files ?? [])]; if (!l.length) return; const r = addLocal(l); if (r.skipped) notify({ title: `${plural(r.skipped, 'file')} left out`, body: 'Local Media shows photos and videos.', kind: 'warn' }) }
  const openId = q.get('open'), opened = list.find((x) => x.media.id === openId)?.media
  const goTo = useCallback((id: string | null, replace: boolean) => setQ(id ? { v: 'local', open: id } : { v: 'local' }, { replace }), [setQ]), step = useCallback((f: CloudFile) => goTo(f.id, true), [goTo])
  const close = useCallback(() => { if (came.current) { came.current = false; nav(-1) } else goTo(null, true) }, [goTo, nav])
  const open = async (x: LocalItem) => { if (!(await readable(x.media.id))) { notify({ title: 'File not available', body: GONE, kind: 'warn' }); return } came.current = true; goTo(x.media.id, false) }
  useEffect(() => (openId ? () => release(openId) : undefined), [openId])
  // after a refresh the browser no longer has the files
  useEffect(() => { if (openId && !opened) close() }, [openId, opened])   // eslint-disable-line react-hooks/exhaustive-deps
  const row = shown.filter((x) => x.media.kind === opened?.kind).map((x) => x.media), at = row.findIndex((f) => f.id === opened?.id)

  const upload = async (l: LocalItem[]) => { const ok = (await Promise.all(l.map(async (x) => ((await readable(x.media.id)) ? x : null)))).filter((x) => !!x); if (ok.length < l.length) notify({ title: `${plural(l.length - ok.length, 'file')} not available`, body: GONE, kind: 'warn' }); if (ok.length) setSend(ok) }
  const forget = (ids: string[]) => { removeLocal(ids); setSel(new Set()) }
  const local = { upload: (f: CloudFile) => { const x = list.find((y) => y.media.id === f.id); if (!x) return; if (document.fullscreenElement) void document.exitFullscreen(); void upload([x]) }, remove: (f: CloudFile) => forget([f.id]) }
  const state = (x: LocalItem) => { if (!x.upload) return ''; const u = ups.find((y) => y.id === x.upload); if (u && active(u)) return u.status === 'uploading' ? `Uploading ${share(u.sent, u.size)}%` : 'Uploading…'; if (u?.status === 'failed') return 'Upload failed'; return cloud.files.some((f) => f.id === x.upload && !f.trashedAt) ? 'Also in My Cloud' : '' }
  const files = (e: DragEvent) => e.dataTransfer.types.includes('Files')

  return (
    <div data-testid="local-media" className="min-h-[60dvh] space-y-4" onDragEnter={(e) => { if (files(e)) { e.preventDefault(); setOver(true) } }} onDragOver={(e) => { if (files(e)) e.preventDefault() }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={(e) => { if (!files(e)) return; e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}>
      <input ref={input} type="file" multiple hidden accept="image/*,video/*,.mkv,.heic,.heif" aria-label="Files from this device" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      {(ups.some(active) || list.some((x) => x.upload && ups.some((u) => u.id === x.upload))) && <Transfers compact />}
      {!list.length ? <Empty icon={<Smartphone size={28} strokeWidth={1.5} />} title="Look at photos and videos from this device"><p>Choose files to view them here. They stay on your device and nothing is uploaded, even without a connection.</p><Button variant="primary" className="mt-3" icon={<FolderOpen size={16} />} onClick={() => input.current?.click()}>Choose from device</Button></Empty> : <>
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-[13.5px] text-muted" data-testid="local-usage"><span className="font-medium text-ink">{plural(list.length, 'file')}</span> · {bytes(list.reduce((n, x) => n + x.file.size, 0))} on this device</p>
          <Button icon={<FolderOpen size={16} />} onClick={() => input.current?.click()}>Choose more</Button>
          {chosen.length ? <><Button variant="primary" icon={<CloudUpload size={16} />} onClick={() => void upload(chosen)}>Upload {chosen.length} to Cloud</Button><Button variant="ghost" onClick={() => forget([...sel])}>Remove from list</Button></> : <Button variant="ghost" onClick={() => setSel(new Set(shown.map((x) => x.media.id)))}>Select all</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-2"><label className="relative min-w-[180px] flex-1"><Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name" aria-label="Search local files" className="h-10 w-full rounded-full border border-line bg-surface pl-10 pr-4 text-sm outline-none focus:border-accent" /></label><select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Show local" className="h-10 rounded-full border border-line bg-surface px-3 text-[13px] outline-none"><option value="any">Everything</option><option value="photo">Photos</option><option value="video">Videos</option></select></div>
        {!shown.length && <Empty title="Nothing matches">Try another name.</Empty>}
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] sm:gap-3">{shown.slice(0, count).map((x, i) => { const f = x.media, on = sel.has(f.id), said = state(x); return (
          <motion.li key={f.id} initial={calm ? false : { opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.2, delay: Math.min(i % 60, 14) * 0.015 }} data-testid="local-file" className="cloud-tile relative min-w-0">
            <button type="button" aria-label={`${f.kind === 'video' ? 'Play' : 'Open'} ${f.name}`} onClick={() => void open(x)} className={cx('block w-full overflow-hidden rounded-xl transition', on && 'ring-[3px] ring-accent', x.missing && 'opacity-45')}><Thumb f={f} className="aspect-square w-full" /></button>
            <button type="button" role="checkbox" aria-checked={on} aria-label={`Select ${f.name}`} onClick={() => setSel((s) => { const n = new Set(s); if (!n.delete(f.id)) n.add(f.id); return n })} className={cx('absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full border-2 transition', on ? 'border-accent bg-accent text-white' : 'border-white bg-black/25 text-transparent')}><Check size={13} strokeWidth={3} /></button>
            <button type="button" aria-label={`Remove ${f.name} from the list`} title="Remove from the list. The file stays on your device." onClick={() => forget([f.id])} className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/40 text-white transition hover:bg-black/60"><X size={14} /></button>
            <div className="flex items-center gap-1 pt-1.5"><div className="min-w-0 flex-1"><div className="truncate text-[12.5px]" title={f.name}>{f.name}</div><div className="flex items-center gap-1 truncate text-[11.5px] text-muted"><Smartphone size={11} className="shrink-0" /><span className="truncate">{x.missing ? 'Not available any more' : said || 'On this device'}</span></div></div>
              {!x.missing && said !== 'Also in My Cloud' && !said.startsWith('Uploading') && <button type="button" aria-label={`Upload ${f.name} to Cloud`} title="Upload to Cloud" onClick={() => void upload([x])} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-accent transition hover:bg-surface-2"><CloudUpload size={17} /></button>}</div>
          </motion.li>) })}</ul>
        <div ref={end} />
        <p className="text-[12.5px] text-muted">This list is only for now: your browser forgets it when Hobbay is closed or refreshed. Your files are not changed.</p>
      </>}
      {over && <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-3xl border-2 border-dashed border-gold bg-bg/85 text-center"><div><Smartphone size={34} className="mx-auto text-accent" /><p className="mt-3 text-lg font-semibold">Drop to look at them here</p><p className="mt-1 text-[13.5px] text-muted">Nothing is uploaded</p></div></div>}
      {opened?.kind === 'photo' && <PhotoViewer file={opened} prev={row[at - 1]} next={row[at + 1]} onGo={step} onClose={close} local={local} />}
      {opened?.kind === 'video' && <VideoPlayer file={opened} queue={row} onGo={step} onClose={close} local={local} />}
      {/* above the viewer, which covers the page */}
      {send && createPortal(<div className="relative z-[90]"><UploadDialog files={send.map((x) => x.file)} onClose={() => setSend(null)} onStart={(ids) => { send.forEach((x, i) => setUpload(x.media.id, ids[i])); setSel(new Set()) }} /></div>, document.body)}
    </div>
  )
}
