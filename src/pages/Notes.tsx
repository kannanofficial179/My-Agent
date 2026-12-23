import { useEffect, useMemo, useRef, useState } from 'react'
import { ShareButton } from '@/share/ui/ShareButton'
import { fromNotes } from '@/share/serialize'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, ImageIcon, Pin, PinOff, Plus, Search, StickyNote, Trash2, X } from 'lucide-react'
import { compressImage, MAX_NOTE_PHOTOS } from '@/lib/image'
import { Button, Card, Empty, PageHeader, cx } from '@/components/ui'
import { ConfirmModal } from '@/games/shared/ui'
import { usePA } from '@/pa/store'
import { usePagePublish } from '@/agent/page/context'
import { fmtAgo } from '@/pa/logic'
import { BudgetTab } from '@/budgets/ui/BudgetTab'
import { Segmented } from '@/components/ui'

function NotesBoard() {
  const notes = usePA((s) => s.notes)
  const [sp, setSp] = useSearchParams()
  const [q, setQ] = useState('')
  const [confirm, setConfirm] = useState(false)
  const selectedId = sp.get('id')
  const sel = notes.find((n) => n.id === selectedId) ?? null
  // `base` is what the store held when the draft last matched it, so an edit made elsewhere can be told apart from unsaved typing
  const [draft, setDraft] = useState({ id: '', title: '', body: '', base: { title: '', body: '' } })
  const mine = sel && draft.id === sel.id ? draft : null
  const title = mine?.title ?? sel?.title ?? '', body = mine?.body ?? sel?.body ?? ''
  const saved = !mine || (mine.title === mine.base.title && mine.body === mine.base.body)
  const edit = (patch: { title?: string; body?: string }) => { if (sel) setDraft((d) => ({ ...(d.id === sel.id ? d : { id: sel.id, title: sel.title, body: sel.body, base: { title: sel.title, body: sel.body } }), ...patch })) }
  const pending = useRef<{ id: string; title: string; body: string } | null>(null)
  const pick = useRef<HTMLInputElement>(null); const [photoErr, setPhotoErr] = useState(''); const [zoom, setZoom] = useState<string | null>(null)
  const addPhotos = async (files: FileList | null) => {
    if (!sel || !files?.length) return; setPhotoErr('')
    const room = MAX_NOTE_PHOTOS - (sel.images?.length ?? 0); if (room <= 0) return setPhotoErr(`A note can hold ${MAX_NOTE_PHOTOS} photos.`)
    try { const added: string[] = []; for (const f of [...files].slice(0, room)) { if (!f.type.startsWith('image/')) { setPhotoErr('Only pictures can be attached.'); continue } added.push(await compressImage(f)) }
      if (added.length) await usePA.getState().updateNote(sel.id, { images: [...(sel.images ?? []), ...added] }); if (files.length > room) setPhotoErr(`Only ${room} more photo${room === 1 ? '' : 's'} fit in this note.`)
    } catch (e) { setPhotoErr(e instanceof Error ? e.message : 'The photo couldn’t be added.') }
    if (pick.current) pick.current.value = ''
  }
  usePagePublish('note', sel ? { entity: { type: 'note', id: sel.id, name: sel.title || 'Untitled' }, workflow: 'note-editing' } : null)

  const list = useMemo(() => {
    const term = q.trim().toLowerCase()
    return [...notes].filter((n) => !term || `${n.title} ${n.body}`.toLowerCase().includes(term)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
  }, [notes, q])

  // load the draft when the selection changes, and take in edits made elsewhere (the assistant) without touching unsaved typing
  useEffect(() => {
    if (!sel) return
    const base = { title: sel.title, body: sel.body }
    setDraft((d) => (d.id !== sel.id ? { id: sel.id, ...base, base }
      : d.base.title === base.title && d.base.body === base.body ? d
      : { id: d.id, title: d.title === d.base.title ? base.title : d.title, body: d.body === d.base.body ? base.body : d.body, base }))
  }, [sel])
  // autosave edits
  useEffect(() => {
    if (!draft.id || (draft.title === draft.base.title && draft.body === draft.base.body)) { pending.current = null; return }
    pending.current = { id: draft.id, title: draft.title, body: draft.body }
    const t = setTimeout(() => { pending.current = null; void usePA.getState().updateNote(draft.id, { title: draft.title, body: draft.body }) }, 400)
    return () => clearTimeout(t)
  }, [draft])
  // leaving the note or the page inside those 400 ms saves at once
  useEffect(() => {
    const flush = () => { const p = pending.current; pending.current = null; if (p) void usePA.getState().updateNote(p.id, { title: p.title, body: p.body }) }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [selectedId])

  const create = async () => { const n = await usePA.getState().addNote({}); setSp({ id: n.id }) }
  const open = (id: string) => setSp({ id })

  return (
    <div>
      <PageHeader title="Notes" actions={<Button variant="primary" onClick={create} icon={<Plus size={16} />}>New note</Button>} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className={cx('space-y-3', sel && 'hidden lg:block')}>
          <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" aria-label="Search notes" className="h-10 w-full rounded-xl border border-line bg-surface-2 pl-9 pr-3 text-sm outline-none focus:border-accent" /></div>
          {list.length === 0 ? <Empty icon={<StickyNote size={26} />} title={q ? 'No matching notes' : 'No notes yet'}>{q ? 'Try a different search.' : 'Create your first note, or capture one from the Home screen.'}</Empty> : (
            <ul className="space-y-1.5" aria-label="Notes">{list.map((n) => (
              <li key={n.id}><button onClick={() => open(n.id)} aria-current={n.id === selectedId} className={cx('w-full rounded-2xl border px-4 py-3 text-left transition', n.id === selectedId ? 'border-accent/40 bg-surface-2' : 'border-line bg-surface hover:bg-surface-2')}>
                <div className="flex items-center gap-1.5">{n.pinned && <Pin size={12} className="shrink-0 text-accent" />}<span className="truncate text-sm font-medium">{n.title || 'Untitled'}</span></div>
                <div className="mt-0.5 flex items-start gap-1 text-xs text-muted">{!!n.images?.length && <ImageIcon size={12} className="mt-0.5 shrink-0" aria-label={`${n.images.length} photo${n.images.length === 1 ? '' : 's'}`} />}<span className="line-clamp-2 min-w-0 break-words">{n.body || (n.images?.length ? 'Photo' : 'No additional text')}</span></div><div className="mt-1 text-[11px] text-muted">{fmtAgo(n.updatedAt, Date.now())}</div>
              </button></li>))}</ul>
          )}
        </div>
        <div className={cx(!sel && 'hidden lg:block')}>
          {sel ? (
            <Card className="p-5" data-testid="note-editor" data-immersive data-share-host>
              <div className="mb-3 flex items-center gap-2">
                <button className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-surface-2 lg:hidden" aria-label="Back to notes" onClick={() => setSp({})}><ArrowLeft size={17} /></button>
                <span className="flex-1 text-xs text-muted" role="status">{saved ? 'Saved' : 'Saving…'}</span>
                <Button size="sm" variant="ghost" onClick={() => void usePA.getState().updateNote(sel.id, { pinned: !sel.pinned })} icon={sel.pinned ? <PinOff size={14} /> : <Pin size={14} />}>{sel.pinned ? 'Unpin' : 'Pin'}</Button>
                <button type="button" aria-label="Add photo" title="Add photo" onClick={() => pick.current?.click()} className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-ink transition hover:bg-surface-3"><Plus size={18} /></button>
                <input ref={pick} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void addPhotos(e.target.files)} />
                <ShareButton build={() => fromNotes([sel])} />
                <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} icon={<Trash2 size={14} />}>Delete</Button>
              </div>
              <input value={title} onChange={(e) => edit({ title: e.target.value })} placeholder="Title" aria-label="Note title" className="w-full bg-transparent text-2xl font-semibold tracking-tight outline-none placeholder:text-muted/60" />
              <textarea value={body} onChange={(e) => edit({ body: e.target.value })} placeholder="Start writing…" aria-label="Note body" className="mt-3 min-h-[320px] w-full resize-y whitespace-pre-wrap break-words bg-transparent text-[15px] leading-relaxed outline-none placeholder:text-muted/60" />
            {(!!sel.images?.length || photoErr) && <div className="mt-4">
                {photoErr && <p role="alert" className="mb-2 text-[13px] text-bad">{photoErr}</p>}
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Photos">{sel.images?.map((src, i) => <li key={i} className="group relative aspect-square overflow-hidden rounded-2xl bg-surface-2"><button className="h-full w-full" aria-label={`Open photo ${i + 1}`} onClick={() => setZoom(src)}><img src={src} alt={`Attached photo ${i + 1}`} className="h-full w-full object-cover" /></button><button aria-label={`Remove photo ${i + 1}`} onClick={() => void usePA.getState().updateNote(sel.id, { images: sel.images!.filter((_, k) => k !== i) })} className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/55 text-white"><X size={14} /></button></li>)}</ul></div>}
            </Card>
          ) : <Empty icon={<StickyNote size={26} />} title="Select a note">Pick a note from the list, or create a new one.</Empty>}
        </div>
      </div>
      {zoom && <div role="dialog" aria-label="Photo" onClick={() => setZoom(null)} className="fixed inset-0 z-[80] grid place-items-center bg-black/80 p-4"><img src={zoom} alt="" className="max-h-full max-w-full rounded-2xl" /><button aria-label="Close photo" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/20 text-white"><X size={20} /></button></div>}
      <ConfirmModal open={confirm} title="Delete this note?" body="It will be removed from this device. This cannot be undone." confirm="Delete" danger onClose={() => setConfirm(false)} onConfirm={() => { pending.current = null; void usePA.getState().deleteNote(sel!.id); setSp({}) }} />
    </div>
  )
}

/** Notes, with a dedicated Budget section beside them. The notes themselves are untouched. */
export default function Notes() {
  const [sp, setSp] = useSearchParams(); const tab = sp.get('tab') === 'budget' ? 'budget' : 'notes'
  const go = (v: 'notes' | 'budget') => { const n = new URLSearchParams(); if (v === 'budget') n.set('tab', 'budget'); setSp(n) }
  return (
    <div>
      <div className={cx('mb-4', tab === 'notes' && sp.get('id') && 'hidden lg:block')}><Segmented label="Notes sections" value={tab} onChange={go} options={[{ value: 'notes', label: 'Notes' }, { value: 'budget', label: 'Budget' }]} /></div>
      {tab === 'budget' ? <><PageHeader title="Budget" subtitle="Plan, collect and track money for anything" /><BudgetTab /></> : <NotesBoard />}
    </div>
  )
}
