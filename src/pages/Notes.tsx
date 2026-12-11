import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Pin, PinOff, Plus, Search, StickyNote, Trash2 } from 'lucide-react'
import { Button, Card, Empty, PageHeader, cx } from '@/components/ui'
import { ConfirmModal } from '@/games/shared/ui'
import { usePA } from '@/pa/store'
import { usePagePublish } from '@/agent/page/context'
import { fmtAgo } from '@/pa/logic'

export default function Notes() {
  const notes = usePA((s) => s.notes)
  const [sp, setSp] = useSearchParams()
  const [q, setQ] = useState('')
  const [confirm, setConfirm] = useState(false)
  const selectedId = sp.get('id')
  const sel = notes.find((n) => n.id === selectedId) ?? null
  const [title, setTitle] = useState(''); const [body, setBody] = useState(''); const [saved, setSaved] = useState(true)
  const loadedFor = useRef<string | null>(null)
  usePagePublish('note', sel ? { entity: { type: 'note', id: sel.id, name: sel.title || 'Untitled' }, workflow: 'note-editing' } : null)

  const list = useMemo(() => {
    const term = q.trim().toLowerCase()
    return [...notes].filter((n) => !term || `${n.title} ${n.body}`.toLowerCase().includes(term)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
  }, [notes, q])

  // load the draft when the selection changes
  useEffect(() => { if (sel && loadedFor.current !== sel.id) { loadedFor.current = sel.id; setTitle(sel.title); setBody(sel.body); setSaved(true) } if (!sel) loadedFor.current = null }, [sel])
  // autosave edits
  useEffect(() => {
    if (!sel || loadedFor.current !== sel.id || (title === sel.title && body === sel.body)) return
    setSaved(false)
    const t = setTimeout(() => { void usePA.getState().updateNote(sel.id, { title, body }).then(() => setSaved(true)) }, 400)
    return () => clearTimeout(t)
  }, [title, body, sel])

  const create = async () => { const n = await usePA.getState().addNote({}); setSp({ id: n.id }) }
  const open = (id: string) => setSp({ id })

  return (
    <div>
      <PageHeader title="Notes" actions={<Button variant="primary" onClick={create} icon={<Plus size={16} />}>New note</Button>} />
      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <div className={cx('space-y-3', sel && 'hidden lg:block')}>
          <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes" aria-label="Search notes" className="h-10 w-full rounded-xl border border-line bg-surface-2 pl-9 pr-3 text-sm outline-none focus:border-accent" /></div>
          {list.length === 0 ? <Empty icon={<StickyNote size={26} />} title={q ? 'No matching notes' : 'No notes yet'}>{q ? 'Try a different search.' : 'Create your first note, or capture one from the Home screen.'}</Empty> : (
            <ul className="space-y-1.5" aria-label="Notes">{list.map((n) => (
              <li key={n.id}><button onClick={() => open(n.id)} aria-current={n.id === selectedId} className={cx('w-full rounded-2xl border px-4 py-3 text-left transition', n.id === selectedId ? 'border-accent/40 bg-surface-2' : 'border-line bg-surface hover:bg-surface-2')}>
                <div className="flex items-center gap-1.5">{n.pinned && <Pin size={12} className="shrink-0 text-accent" />}<span className="truncate text-sm font-medium">{n.title || 'Untitled'}</span></div>
                <div className="mt-0.5 truncate text-xs text-muted">{n.body || 'No additional text'}</div><div className="mt-1 text-[11px] text-muted">{fmtAgo(n.updatedAt, Date.now())}</div>
              </button></li>))}</ul>
          )}
        </div>
        <div className={cx(!sel && 'hidden lg:block')}>
          {sel ? (
            <Card className="p-5" data-testid="note-editor">
              <div className="mb-3 flex items-center gap-2">
                <button className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-surface-2 lg:hidden" aria-label="Back to notes" onClick={() => setSp({})}><ArrowLeft size={17} /></button>
                <span className="flex-1 text-xs text-muted" role="status">{saved ? 'Saved' : 'Saving…'}</span>
                <Button size="sm" variant="ghost" onClick={() => void usePA.getState().updateNote(sel.id, { pinned: !sel.pinned })} icon={sel.pinned ? <PinOff size={14} /> : <Pin size={14} />}>{sel.pinned ? 'Unpin' : 'Pin'}</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} icon={<Trash2 size={14} />}>Delete</Button>
              </div>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Note title" className="w-full bg-transparent text-2xl font-semibold tracking-tight outline-none placeholder:text-muted/60" />
              <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Start writing…" aria-label="Note body" className="mt-3 min-h-[320px] w-full resize-y bg-transparent text-[15px] leading-relaxed outline-none placeholder:text-muted/60" />
            </Card>
          ) : <Empty icon={<StickyNote size={26} />} title="Select a note">Pick a note from the list, or create a new one.</Empty>}
        </div>
      </div>
      <ConfirmModal open={confirm} title="Delete this note?" body="It will be removed from this device. This cannot be undone." confirm="Delete" danger onClose={() => setConfirm(false)} onConfirm={() => { void usePA.getState().deleteNote(sel!.id); setSp({}) }} />
    </div>
  )
}
