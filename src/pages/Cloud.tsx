import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Activity, ArrowDownUp, Check, ChevronRight, Clock3, Cloud as CloudIcon, Download, Eye, Files, Film, Folder, FolderInput, FolderPlus, HardDrive, Image as Picture, Images, LayoutGrid, List, MoreVertical, Pencil, Plus, RotateCcw, Search, Smartphone, Star, Trash2, Upload, X } from 'lucide-react'
import { Button, Card, Empty, Modal, Segmented, cx } from '@/components/ui'
import { firebaseConfigured } from '@/lib/firebase'
import { useAuth } from '@/lib/auth'
import { bytes, pick, plural, trail, usageOf } from '@/cloud/logic'
import { checkService, retryCloud, useCloudLibrary } from '@/cloud/store'
import type { CloudFile, CloudFolder, CloudKind, Sort, View } from '@/cloud/types'
import { active, recoverUploads, useUploads } from '@/cloud/uploads'
import { downloading, useDownloads } from '@/cloud/downloads'
import { act } from '@/cloud/ui/act'
import { Thumb } from '@/cloud/ui/bits'
import { Facts } from '@/cloud/ui/Facts'
import { PhotoViewer } from '@/cloud/ui/PhotoViewer'
import { Storage } from '@/cloud/ui/Storage'
import { Transfers } from '@/cloud/ui/Transfers'
import { LocalMedia } from '@/cloud/ui/LocalMedia'
import { UploadDialog } from '@/cloud/ui/UploadDialog'
import { VideoPlayer } from '@/cloud/ui/VideoPlayer'

const VIEWS: { id: View; label: string; icon: typeof Files; none: [string, string] }[] = [
  { id: 'all', label: 'All files', icon: Files, none: ['Your cloud is empty', 'Upload photos and videos once, then open them on any device you sign in on.'] },
  { id: 'photos', label: 'Photos', icon: Picture, none: ['No photos yet', 'Photos you upload appear here.'] }, { id: 'videos', label: 'Videos', icon: Film, none: ['No videos yet', 'Videos you upload appear here, ready to play.'] },
  { id: 'albums', label: 'Albums', icon: Images, none: ['No albums yet', 'An album groups files without copying them.'] }, { id: 'folders', label: 'Folders', icon: Folder, none: ['This folder is empty', 'Upload into it, or move files here.'] },
  { id: 'recent', label: 'Recently uploaded', icon: Clock3, none: ['Nothing uploaded yet', 'Your newest files appear here.'] }, { id: 'viewed', label: 'Recently viewed', icon: Eye, none: ['Nothing viewed yet', 'Photos and videos you open appear here.'] },
  { id: 'favourites', label: 'Favourites', icon: Star, none: ['No favourites yet', 'Press the star on a photo or video to keep it here.'] }, { id: 'activity', label: 'Upload activity', icon: Activity, none: ['', ''] },
  { id: 'storage', label: 'Storage', icon: HardDrive, none: ['', ''] }, { id: 'trash', label: 'Trash', icon: Trash2, none: ['Trash is empty', 'Files you delete wait here until you delete them forever.'] },
]
const STEP = 60, LAYOUT = 'hobbay-cloud-layout'
const ACCEPT = 'image/*,video/*,audio/*,.mkv,.heic,.heif,.pdf,.zip,.txt,.md,.csv,.json,.doc,.docx,.xls,.xlsx,.ppt,.pptx'

/** Two libraries that share a viewer and nothing else. */
export default function MediaPage() {
  const [q] = useSearchParams(); return q.get('v') === 'local' ? <Page><LocalMedia /></Page> : <MyCloud />
}

function MyCloud() {
  const user = useAuth((s) => s.user), lib = useCloudLibrary(), nav = useNavigate(), [q, setQ] = useSearchParams(), [send, setSend] = useState<File[] | null>(null), calm = useReducedMotion()
  const view = (VIEWS.find((v) => v.id === q.get('v'))?.id ?? 'all') as View, albumId = q.get('album'), folderId = view === 'folders' ? q.get('folder') : null
  const album = lib.folders.find((f) => f.id === albumId && f.kind === 'album') ?? null, folder = lib.folders.find((f) => f.id === folderId && f.kind === 'folder') ?? null
  const [text, setText] = useState(q.get('q') ?? ''), search = useDeferredValue(text), [sort, setSort] = useState<Sort>((['newest', 'oldest', 'name', 'size'] as const).find((s) => s === q.get('sort')) ?? 'newest'), [kind, setKind] = useState<CloudKind | 'any'>('any')
  const [grid, setGrid] = useState(() => { try { return localStorage.getItem(LAYOUT) !== 'list' } catch { return true } }), [sel, setSel] = useState<Set<string>>(new Set()), [choosing, setChoosing] = useState(false), [count, setCount] = useState(STEP), [over, setOver] = useState(false)
  const [menu, setMenu] = useState<CloudFile | null>(null), [put, setPut] = useState<{ to: 'album' | 'folder'; files: CloudFile[] } | null>(null)
  const input = useRef<HTMLInputElement>(null), end = useRef<HTMLDivElement>(null)

  useEffect(() => { if (lib.status === 'ready') void recoverUploads() }, [lib.status, user?.uid])
  useEffect(() => { try { localStorage.setItem(LAYOUT, grid ? 'grid' : 'list') } catch { /* */ } }, [grid])
  const place = `${view}|${albumId}|${folderId}`
  useEffect(() => { setSel(new Set()); setChoosing(false); setKind('any'); setCount(STEP) }, [place])
  useEffect(() => { setText(q.get('q') ?? '') }, [q.get('q')])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setCount(STEP), [search, sort, kind])

  const files = useMemo(() => pick(lib.files, { view, sort, q: search, kind, folder: folder?.id ?? null, album: album?.id }), [lib.files, view, sort, search, kind, folder?.id, album?.id])
  const visible = files.slice(0, count), chosen = useMemo(() => files.filter((f) => sel.has(f.id)), [files, sel])
  useEffect(() => { const el = end.current; if (!el || count >= files.length) return; const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setCount((n) => n + STEP) }, { rootMargin: '900px' }); o.observe(el); return () => o.disconnect() }, [count, files.length, lib.status, place])

  // ---- opening: the open file is part of the address, so Back closes it and a refresh keeps it
  const openId = q.get('open'), opened = lib.files.find((f) => f.id === openId) ?? null, came = useRef(false)
  const goTo = useCallback((p: Record<string, string | null>, replace = false) => { const n = new URLSearchParams(q); for (const [k, v] of Object.entries(p)) if (v) n.set(k, v); else n.delete(k); setQ(n, { replace }) }, [q, setQ])
  const open = (f: CloudFile) => { came.current = true; goTo({ open: f.id }) }, step = useCallback((f: CloudFile) => goTo({ open: f.id }, true), [goTo])
  const close = useCallback(() => { if (came.current) { came.current = false; nav(-1) } else goTo({ open: null }, true) }, [goTo, nav])
  // the order stays as it was when it was opened, although opening a file moves it in "Recently viewed"
  const line = useRef<string[]>([]); if (!opened) line.current = files.map((f) => f.id)
  const row = useMemo(() => { if (!opened) return []; const by = new Map(lib.files.map((f) => [f.id, f])); const l = line.current.map((id) => by.get(id)).filter((f): f is CloudFile => !!f && f.kind === opened.kind && (!f.trashedAt || view === 'trash')); return l.some((f) => f.id === opened.id) ? l : lib.files.filter((f) => f.kind === opened.kind && !f.trashedAt).sort((a, b) => b.uploadedAt - a.uploadedAt) }, [opened, lib.files, view])
  const at = row.findIndex((f) => f.id === opened?.id), last = useRef(-1); if (at >= 0) last.current = at
  // the open one was moved to Trash or deleted: go on to the one beside it
  const lost = !!openId && lib.status === 'ready' && (!opened || (!!opened.trashedAt && view !== 'trash'))
  useEffect(() => { if (!lost) return; close() }, [lost])   // eslint-disable-line react-hooks/exhaustive-deps

  const add = (list: FileList | File[] | null) => { const l = [...(list ?? [])]; if (l.length) setSend(l) }
  const dragging = (e: DragEvent) => e.dataTransfer.types.includes('Files')
  const toggle = (f: CloudFile) => setSel((s) => { const n = new Set(s); if (!n.delete(f.id)) n.add(f.id); return n })
  const doneSel = () => { setSel(new Set()); setChoosing(false) }
  const picking = choosing || sel.size > 0, trash = view === 'trash', V = VIEWS.find((v) => v.id === view)!, listing = !['activity', 'storage'].includes(view) && !(view === 'albums' && !album)
  const going = useUploads((s) => s.list.filter(active).length), saving = useDownloads((s) => s.list.filter(downloading).length)
  const albums = lib.folders.filter((f) => f.kind === 'album'), within = lib.folders.filter((f) => f.kind === 'folder' && f.parentId === (folder?.id ?? null))

  if (!firebaseConfigured) return <Page><Empty icon={<CloudIcon size={28} />} title="Cloud isn’t available here">This copy of Hobbay works without an account, so there is nowhere to keep your files.</Empty></Page>

  return (
    <div onDragEnter={(e) => { if (dragging(e)) { e.preventDefault(); setOver(true) } }} onDragOver={(e) => { if (dragging(e)) e.preventDefault() }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={(e) => { if (!dragging(e)) return; e.preventDefault(); setOver(false); add(e.dataTransfer.files) }} data-testid="cloud" className="min-h-[70dvh]">
      <Page actions={<><input ref={input} type="file" multiple hidden accept={ACCEPT} aria-label="Files to upload" onChange={(e) => { add(e.target.files); e.target.value = '' }} /><Button variant="primary" icon={<Upload size={16} />} onClick={() => input.current?.click()}>Upload to Cloud</Button></>}>
        {(lib.service === 'missing' || lib.service === 'blocked') && <Notice title="Uploads aren’t ready yet" body="Cloud is still being set up, so files can’t be added right now. Please try again later." />}
        <div className="lg:grid lg:grid-cols-[190px_minmax(0,1fr)] lg:gap-6">
          <nav aria-label="Cloud sections" className="hide-scrollbar -mx-1 mb-4 flex gap-1 overflow-x-auto px-1 lg:mb-0 lg:flex-col lg:self-start">
            {VIEWS.map((v) => { const on = v.id === view, n = v.id === 'activity' ? going + saving : 0; return <button key={v.id} aria-current={on ? 'page' : undefined} onClick={() => setQ(v.id === 'all' ? {} : { v: v.id })} className={cx('flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-[13.5px] transition', on ? 'bg-surface-3 font-medium text-ink' : 'text-muted hover:bg-surface-2 hover:text-ink')}><v.icon size={16} strokeWidth={1.8} />{v.label}{n > 0 && <span className="rounded-full bg-gold px-1.5 text-[11px] font-semibold text-white">{n}</span>}</button> })}
          </nav>
          <div className="min-w-0 space-y-4">
            {view !== 'activity' && <Transfers compact />}
            {(folder || view === 'folders' || album) && <Crumbs folder={folder} album={album} path={trail(lib.folders, folder?.id ?? null)} go={(p) => setQ(p)} files={lib.files} />}
            {listing && <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-[180px] flex-1"><Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={album ? `Search in ${album.name}` : 'Search by name'} aria-label="Search files" className="h-10 w-full rounded-full border border-line bg-surface pl-10 pr-4 text-sm outline-none focus:border-accent" /></label>
              {!['photos', 'videos'].includes(view) && <select value={kind} onChange={(e) => setKind(e.target.value as CloudKind)} aria-label="Show" className="h-10 rounded-full border border-line bg-surface px-3 text-[13px] outline-none"><option value="any">Everything</option><option value="photo">Photos</option><option value="video">Videos</option><option value="file">Other files</option></select>}
              {!['recent', 'viewed'].includes(view) && <label className="flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface pl-3 text-[13px]"><ArrowDownUp size={14} className="text-muted" /><select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort by" className="h-full rounded-r-full bg-transparent pr-3 outline-none"><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="name">Name</option><option value="size">Largest</option></select></label>}
              <div className="max-sm:hidden"><Segmented label="Layout" value={grid ? 'grid' : 'list'} onChange={(x) => setGrid(x === 'grid')} options={[{ value: 'grid', label: <LayoutGrid size={15} aria-label="Grid" /> }, { value: 'list', label: <List size={15} aria-label="List" /> }]} /></div>
              <button type="button" aria-label={grid ? 'Show as a list' : 'Show as a grid'} onClick={() => setGrid(!grid)} className="grid h-10 w-10 place-items-center rounded-full border border-line bg-surface sm:hidden">{grid ? <List size={16} /> : <LayoutGrid size={16} />}</button>
              {files.length > 0 && <Button variant="ghost" size="sm" onClick={() => (picking ? doneSel() : setChoosing(true))}>{picking ? 'Done' : 'Select'}</Button>}
            </div>}

            {lib.status === 'error' ? <Empty icon={<CloudIcon size={28} />} title="Your library couldn’t be opened"><p>{lib.error}</p><Button className="mt-3" onClick={() => { retryCloud(); void checkService() }}>Try again</Button></Empty>
              : lib.status !== 'ready' ? <Skeleton grid={grid} />
              : view === 'activity' ? <Card><Transfers /></Card>
              : view === 'storage' ? <Storage files={lib.files} onOpen={open} onTrash={() => setQ({ v: 'trash' })} />
              : view === 'albums' && !album ? <Albums albums={albums} files={lib.files} onOpen={(a) => setQ({ v: 'albums', album: a.id })} onNew={() => void act.create('album').then((a) => { if (a) setQ({ v: 'albums', album: a.id }) })} />
              : <>
                {view === 'folders' && !search && <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">{within.map((f) => <button key={f.id} onClick={() => setQ({ v: 'folders', folder: f.id })} className="card flex items-center gap-3 p-3.5 text-left transition hover:bg-surface-2"><Folder size={20} className="shrink-0 text-accent" fill="currentColor" fillOpacity={0.18} /><span className="min-w-0"><span className="block truncate text-[14px] font-medium">{f.name}</span><span className="text-[12px] text-muted">{plural(lib.files.filter((x) => x.folderId === f.id && !x.trashedAt).length, 'file')}</span></span></button>)}<button onClick={() => void act.create('folder', folder?.id ?? null)} className="flex items-center gap-3 rounded-2xl border border-dashed border-line p-3.5 text-[14px] text-muted transition hover:text-ink"><FolderPlus size={19} />New folder</button></div>}
                {trash && files.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted"><span>{plural(files.length, 'file')} using {bytes(usageOf(lib.files).trash.size)}. Nothing here is deleted until you do it.</span><Button size="sm" variant="danger" onClick={() => void act.erase(files)}>Empty Trash</Button></div>}
                {!files.length ? <Empty icon={<V.icon size={28} strokeWidth={1.5} />} title={search || kind !== 'any' ? 'Nothing matches' : album ? 'This album is empty' : V.none[0]}><p>{search ? `No file here is called “${search}”.` : kind !== 'any' ? 'Try showing everything.' : album ? 'Select files anywhere in Cloud and add them, or upload straight into it.' : V.none[1]}</p>{!search && !trash && <Button className="mt-3" icon={<Upload size={15} />} onClick={() => input.current?.click()}>Choose files</Button>}</Empty>
                  : grid ? <ul data-testid="cloud-grid" className="grid grid-cols-3 gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:gap-3">{visible.map((f, i) => <Tile key={f.id} f={f} i={i % STEP} on={sel.has(f.id)} picking={picking} open={() => open(f)} toggle={() => toggle(f)} menu={() => setMenu(f)} calm={!!calm} />)}</ul>
                  : <ul data-testid="cloud-list" className="divide-y divide-line">{visible.map((f) => <Line key={f.id} f={f} on={sel.has(f.id)} picking={picking} open={() => open(f)} toggle={() => toggle(f)} menu={() => setMenu(f)} />)}</ul>}
                <div ref={end} />
              </>}
          </div>
        </div>
      </Page>

      <AnimatePresence>{picking && <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={{ duration: calm ? 0 : 0.2 }} role="toolbar" aria-label="Selected files" className="glass glass-strong fixed inset-x-3 bottom-[calc(84px+var(--dock)+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-2xl items-center gap-1 rounded-2xl p-2 lg:bottom-[calc(20px+var(--dock))]">
        <span className="min-w-0 flex-1 truncate px-2 text-[13px] font-medium tabular-nums" aria-live="polite">{chosen.length ? `${chosen.length} selected · ${bytes(chosen.reduce((n, f) => n + f.size, 0))}` : 'Choose files'}</span>
        <Tool label={chosen.length === files.length ? 'Select none' : 'Select all'} onClick={() => setSel(chosen.length === files.length ? new Set() : new Set(files.map((f) => f.id)))}><Check size={18} /></Tool>
        {trash ? <><Tool label="Put back" off={!chosen.length} onClick={() => void act.restore(chosen).then(doneSel)}><RotateCcw size={18} /></Tool><Tool label="Delete forever" off={!chosen.length} onClick={() => void act.erase(chosen).then((y) => { if (y) doneSel() })}><Trash2 size={18} /></Tool></> : <>
          <Tool label="Download selected" off={!chosen.length} onClick={() => { void act.download(chosen); doneSel() }}><Download size={18} /></Tool>
          <Tool label="Favourite selected" off={!chosen.length} onClick={() => void act.favourite(chosen)}><Star size={18} /></Tool>
          <Tool label="Add to album" off={!chosen.length} onClick={() => setPut({ to: 'album', files: chosen })}><Images size={18} /></Tool>
          {album ? <Tool label="Remove from this album" off={!chosen.length} onClick={() => void act.takeOut(chosen, album).then(doneSel)}><X size={18} /></Tool> : <Tool label="Move to folder" off={!chosen.length} onClick={() => setPut({ to: 'folder', files: chosen })}><FolderInput size={18} /></Tool>}
          <Tool label="Move selected to Trash" off={!chosen.length} onClick={() => void act.trash(chosen).then((y) => { if (y) doneSel() })}><Trash2 size={18} /></Tool></>}
        <Tool label="Stop selecting" onClick={doneSel}><X size={18} /></Tool>
      </motion.div>}</AnimatePresence>

      {over && <div className="pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-3xl border-2 border-dashed border-gold bg-bg/85 text-center"><div><Upload size={34} className="mx-auto text-accent" /><p className="mt-3 text-lg font-semibold">Drop to upload{album ? ` to ${album.name}` : folder ? ` to ${folder.name}` : ''}</p></div></div>}
      {menu && <FileMenu f={lib.files.find((x) => x.id === menu.id) ?? menu} trash={trash} album={album} onPut={(to) => { setPut({ to, files: [menu] }); setMenu(null) }} onClose={() => setMenu(null)} onOpen={() => { open(menu); setMenu(null) }} />}
      {send && <UploadDialog files={send} folderId={folder?.id} albumId={album?.id} onClose={() => setSend(null)} />}
      {put && <PutDialog put={put} folders={lib.folders} onClose={(did) => { setPut(null); if (did) doneSel() }} />}
      {opened?.kind === 'photo' && !lost && <PhotoViewer file={opened} prev={row[at - 1]} next={row[at + 1]} onGo={step} onClose={close} />}
      {opened?.kind === 'video' && !lost && <VideoPlayer file={opened} queue={row} onGo={step} onClose={close} />}
      <Modal open={opened?.kind === 'file' && !lost} onClose={close} title={opened?.name ?? ''}>{opened && <><Facts f={opened} />{opened.mime.startsWith('audio/') && <Audio f={opened} />}<div className="mt-5 flex gap-2"><Button variant="primary" icon={<Download size={15} />} onClick={() => void act.download([opened])}>Download</Button></div></>}</Modal>
    </div>
  )
}

function Page({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return <><div className="mb-5 flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="tint t-remind grid h-11 w-11 shrink-0 place-items-center rounded-2xl"><CloudIcon size={22} strokeWidth={1.8} /></span><div className="min-w-0"><h1 className="truncate text-[26px] font-semibold leading-tight tracking-tight sm:text-[30px]">Cloud</h1><p className="truncate text-[13px] text-muted">Your photos and videos, private to you</p></div></div>{actions}</div><AreaTabs />{children}</>
}
function AreaTabs() {
  const [q, setQ] = useSearchParams(), calm = useReducedMotion(), at = q.get('v') === 'local' ? 'local' : 'cloud'
  return <div role="tablist" aria-label="Where files are kept" className="mb-5 grid grid-cols-2 gap-1 rounded-2xl bg-surface-2 p-1 sm:inline-grid sm:w-[420px]">{([['cloud', 'My Cloud', 'On all your devices', CloudIcon], ['local', 'Local Media', 'Only on this device', Smartphone]] as const).map(([id, label, hint, Icon]) => <button key={id} role="tab" aria-selected={at === id} onClick={() => setQ(id === 'local' ? { v: 'local' } : {})} className={cx('relative flex items-center gap-2.5 rounded-xl px-3.5 py-2 text-left transition', at === id ? 'text-ink' : 'text-muted hover:text-ink')}>{at === id && <motion.span layoutId="media-area" transition={{ duration: calm ? 0 : 0.22 }} className="absolute inset-0 rounded-xl bg-bg shadow-sm ring-1 ring-[var(--line)]" />}<Icon size={18} strokeWidth={1.8} className="relative shrink-0" /><span className="relative min-w-0"><span className="block text-[14px] font-medium leading-tight">{label}</span><span className="block truncate text-[11.5px] text-muted">{hint}</span></span></button>)}</div>
}
const Notice = ({ title, body }: { title: string; body: string }) => <div role="alert" className="mb-4 rounded-2xl border border-warn/30 bg-warn/10 p-4"><p className="text-[14px] font-semibold">{title}</p><p className="mt-1 text-[13px] leading-relaxed text-muted">{body}</p></div>
const Skeleton = ({ grid }: { grid: boolean }) => <div aria-label="Loading your library" role="status" className={cx(grid ? 'grid grid-cols-3 gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:gap-3' : 'space-y-2')}>{Array.from({ length: grid ? 12 : 8 }, (_, i) => <div key={i} className={cx('cloud-skeleton', grid ? 'aspect-square rounded-xl' : 'h-14 rounded-xl')} />)}</div>
const Tool = ({ label, onClick, off, children }: { label: string; onClick: () => void; off?: boolean; children: ReactNode }) => <button type="button" aria-label={label} title={label} disabled={off} onClick={onClick} className="grid h-10 w-9 shrink-0 place-items-center rounded-xl text-ink transition hover:bg-surface-2 active:scale-95 disabled:opacity-30 sm:w-10">{children}</button>

/** Holding a file selects it, as in a phone's own gallery. */
function useHold(run: () => void) {
  const t = useRef<ReturnType<typeof setTimeout>>(undefined), did = useRef(false), stop = () => clearTimeout(t.current)
  return { did, on: { onPointerDown: (e: React.PointerEvent) => { did.current = false; if (e.pointerType !== 'mouse') t.current = setTimeout(() => { did.current = true; run(); navigator.vibrate?.(12) }, 450) }, onPointerUp: stop, onPointerMove: (e: React.PointerEvent) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 4) stop() }, onPointerCancel: stop, onPointerLeave: stop, onContextMenu: (e: React.MouseEvent) => { if (did.current) e.preventDefault() } } }
}
interface Item { f: CloudFile; on: boolean; picking: boolean; open: () => void; toggle: () => void; menu: () => void }
const Tick = ({ on, toggle, f, className }: { on: boolean; toggle: () => void; f: CloudFile; className?: string }) => <button type="button" role="checkbox" aria-checked={on} aria-label={`Select ${f.name}`} onClick={(e) => { e.stopPropagation(); toggle() }} className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition', on ? 'border-accent bg-accent text-white' : 'border-white bg-black/25 text-transparent', className)}><Check size={13} strokeWidth={3} /></button>

function Tile({ f, i, on, picking, open, toggle, menu, calm }: Item & { i: number; calm: boolean }) {
  const h = useHold(toggle)
  return (
    <motion.li initial={calm ? false : { opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.2, delay: Math.min(i, 14) * 0.015 }} data-testid="cloud-file" className="cloud-tile group relative min-w-0">
      <button type="button" aria-label={`${f.kind === 'video' ? 'Play' : 'Open'} ${f.name}`} {...h.on} onClick={() => { if (h.did.current) return; if (picking) toggle(); else open() }} className={cx('block w-full select-none overflow-hidden rounded-xl transition', on && 'ring-[3px] ring-accent')}><Thumb f={f} className={cx('aspect-square w-full transition-transform duration-300', on ? 'scale-[.94]' : 'group-hover:scale-[1.02]')} /></button>
      <Tick f={f} on={on} toggle={toggle} className={cx('absolute left-2 top-2 transition-opacity', !on && !picking && 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100 max-sm:hidden')} />
      {f.favourite && <Star size={14} aria-label="Favourite" className="pointer-events-none absolute right-2 top-2 text-white drop-shadow max-sm:right-1.5" fill="currentColor" />}
      <CloudIcon size={14} aria-label="In My Cloud" className="pointer-events-none absolute bottom-1.5 left-1.5 text-white drop-shadow sm:hidden" />
      <div className="flex items-center gap-1 pt-1.5 max-sm:hidden"><span className="min-w-0 flex-1"><span className="block truncate text-[12.5px]" title={f.name}>{f.name}</span><span className="flex items-center gap-1 text-[11.5px] text-muted"><CloudIcon size={11} className="shrink-0" />In My Cloud</span></span><button type="button" aria-label={`More for ${f.name}`} onClick={menu} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><MoreVertical size={15} /></button></div>
    </motion.li>
  )
}
function Line({ f, on, picking, open, toggle, menu }: Item) {
  const h = useHold(toggle)
  return (
    <li data-testid="cloud-file" className={cx('cloud-tile flex items-center gap-3 rounded-xl px-1 py-2 transition', on && 'bg-accent/10')}>
      <Tick f={f} on={on} toggle={toggle} className={cx(!on && 'border-line !bg-transparent', !picking && 'max-sm:hidden')} />
      <button type="button" aria-label={`${f.kind === 'video' ? 'Play' : 'Open'} ${f.name}`} {...h.on} onClick={() => { if (h.did.current) return; if (picking) toggle(); else open() }} className="flex min-w-0 flex-1 select-none items-center gap-3 text-left"><Thumb f={f} plain className="h-12 w-12 shrink-0 rounded-lg" /><span className="min-w-0 flex-1"><span className="flex items-center gap-1.5"><span className="truncate text-[14px]">{f.name}</span>{f.favourite && <Star size={12} className="shrink-0 text-accent" fill="currentColor" />}</span><span className="text-[12px] tabular-nums text-muted">In My Cloud · {bytes(f.size)} · {new Date(f.uploadedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span></span></button>
      <button type="button" aria-label={`More for ${f.name}`} onClick={menu} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2"><MoreVertical size={16} /></button>
    </li>
  )
}

function Albums({ albums, files, onOpen, onNew }: { albums: CloudFolder[]; files: CloudFile[]; onOpen: (a: CloudFolder) => void; onNew: () => void }) {
  return <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{albums.map((a) => { const l = files.filter((f) => !f.trashedAt && f.albumIds.includes(a.id)), cover = l.filter((f) => f.thumbPath).sort((x, y) => y.uploadedAt - x.uploadedAt)[0]; return <li key={a.id}><button onClick={() => onOpen(a)} className="group block w-full text-left"><div className="aspect-[4/3] overflow-hidden rounded-2xl bg-surface-2">{cover ? <Thumb f={cover} plain className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]" /> : <div className="grid h-full place-items-center text-muted"><Images size={26} strokeWidth={1.5} /></div>}</div><div className="mt-2 truncate text-[14px] font-medium">{a.name}</div><div className="text-[12.5px] text-muted">{plural(l.length, 'item')}</div></button></li> })}<li><button onClick={onNew} className="grid aspect-[4/3] w-full place-items-center rounded-2xl border border-dashed border-line text-[14px] text-muted transition hover:text-ink"><span className="flex items-center gap-2"><Plus size={17} />New album</span></button></li></ul>
}
function Crumbs({ folder, album, path, go, files }: { folder: CloudFolder | null; album: CloudFolder | null; path: CloudFolder[]; go: (p: Record<string, string>) => void; files: CloudFile[] }) {
  const it = album ?? folder, inside = it ? files.filter((f) => !f.trashedAt && (it.kind === 'album' ? f.albumIds.includes(it.id) : f.folderId === it.id)) : []
  const b = 'rounded-lg px-1.5 py-1 hover:bg-surface-2'
  return <div className="flex flex-wrap items-center gap-1 text-[14px]"><button className={cx(b, 'text-muted')} onClick={() => go({ v: album ? 'albums' : 'folders' })}>{album ? 'Albums' : 'Folders'}</button>{(album ? [album] : path).map((f) => <span key={f.id} className="flex items-center gap-1"><ChevronRight size={14} className="text-muted" /><button className={cx(b, f.id === it?.id && 'font-semibold')} onClick={() => go(album ? { v: 'albums', album: f.id } : { v: 'folders', folder: f.id })}>{f.name}</button></span>)}
    {it && <span className="ml-auto flex"><Tool label={`Rename ${it.kind}`} onClick={() => void act.renameGroup(it)}><Pencil size={16} /></Tool><Tool label={`Delete ${it.kind}`} onClick={() => void act.removeGroup(it, inside).then((y) => { if (y) go(it.kind === 'album' ? { v: 'albums' } : it.parentId ? { v: 'folders', folder: it.parentId } : { v: 'folders' }) })}><Trash2 size={16} /></Tool></span>}</div>
}
function FileMenu({ f, trash, album, onPut, onClose, onOpen }: { f: CloudFile; trash: boolean; album: CloudFolder | null; onPut: (to: 'album' | 'folder') => void; onClose: () => void; onOpen: () => void }) {
  const row = (label: string, icon: ReactNode, run: () => void, bad = false) => <button key={label} onClick={run} className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] transition hover:bg-surface-2', bad && 'text-bad')}>{icon}{label}</button>
  const then = (run: () => unknown) => () => { onClose(); void run() }
  return <Modal open onClose={onClose} title={f.name}>
    <div className="-mx-2">{trash ? [row('Put back', <RotateCcw size={17} />, then(() => act.restore([f]))), row('Delete forever', <Trash2 size={17} />, then(() => act.erase([f])), true)] : [
      row(f.kind === 'video' ? 'Play' : 'Open', <Eye size={17} />, onOpen), row(f.favourite ? 'Remove from favourites' : 'Add to favourites', <Star size={17} />, then(() => act.favourite([f]))), row('Download', <Download size={17} />, then(() => act.download([f]))), row('Rename', <Pencil size={17} />, then(() => act.rename(f))),
      row('Add to album', <Images size={17} />, () => onPut('album')), ...(album ? [row('Remove from this album', <X size={17} />, then(() => act.takeOut([f], album)))] : []), row('Move to folder', <FolderInput size={17} />, () => onPut('folder')), row('Move to Trash', <Trash2 size={17} />, then(() => act.trash([f])), true)]}</div>
    <details className="mt-3 border-t border-line pt-3 text-[13.5px]"><summary className="cursor-pointer font-medium">Details</summary><div className="mt-3"><Facts f={f} /></div></details>
  </Modal>
}
function PutDialog({ put, folders, onClose }: { put: { to: 'album' | 'folder'; files: CloudFile[] }; folders: CloudFolder[]; onClose: (did: boolean) => void }) {
  const list = folders.filter((f) => f.kind === put.to), isAlbum = put.to === 'album'
  const go = async (f: CloudFolder | null) => { onClose(true); if (isAlbum) { if (f) await act.addTo(put.files, f) } else await act.move(put.files, f?.id ?? null, f ? `“${f.name}”` : 'the top level') }
  const cls = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] transition hover:bg-surface-2'
  return <Modal open onClose={() => onClose(false)} title={isAlbum ? 'Add to album' : 'Move to folder'}><div className="-mx-2">{!isAlbum && <button className={cls} onClick={() => void go(null)}><Files size={17} />Not in a folder</button>}{list.map((f) => <button key={f.id} className={cls} onClick={() => void go(f)}>{isAlbum ? <Images size={17} /> : <Folder size={17} />}<span className="truncate">{isAlbum ? f.name : trail(folders, f.id).map((x) => x.name).join(' / ')}</span></button>)}<button className={cx(cls, 'text-accent')} onClick={() => void act.create(put.to).then((f) => { if (f) void go(f) })}><Plus size={17} />New {put.to}</button></div></Modal>
}
function Audio({ f }: { f: CloudFile }) {
  const [src, setSrc] = useState(''); useEffect(() => { let on = true; void import('@/cloud/store').then((m) => m.urlOf(f.path)).then((u) => { if (on) setSrc(u) }, () => undefined); return () => { on = false } }, [f.path])
  return src ? <audio controls src={src} className="mt-4 w-full" /> : null
}
