import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Archive, ArchiveRestore, ChevronRight, Download, Folder, MoreHorizontal, PanelLeftClose, Pencil, Pin, PinOff, Search, SquarePen, Trash2 } from 'lucide-react'
import { askConfirm, askText } from '@/components/Dialogs'
import { cx } from '@/components/ui'
import { plainText } from '@/lib/markdown'
import { listMessages } from '../../storage'
import { useApp } from '@/store/app'
import { useChat, type Row } from '../chatStore'
import { ShareDialog } from './ShareDialog'
import type { ChatMessage } from '@/db/types'

const DAY = 86_400_000
/** "Today", "Yesterday", "Previous 7 days", "Previous 30 days", then by month. */
export function groupOf(at: number, now = new Date()): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (at >= start) return 'Today'
  if (at >= start - DAY) return 'Yesterday'
  if (at >= start - 7 * DAY) return 'Previous 7 days'
  if (at >= start - 30 * DAY) return 'Previous 30 days'
  return new Date(at).toLocaleDateString([], { month: 'long', year: 'numeric' })
}
export async function askDelete(c: Pick<Row, 'id' | 'title'>) { if (await askConfirm(`Delete “${c.title}”?`, { body: 'Its messages, the files you added to it and the documents made in it are removed from this device. This can’t be undone.', yes: 'Delete', danger: true })) await useChat.getState().removeConversation(c.id) }
export async function askRename(c: Pick<Row, 'id' | 'title'>) { const t = (await askText('Rename this chat', { placeholder: c.title, yes: 'Rename' }))?.trim(); if (t) await useChat.getState().update(c.id, { title: t.slice(0, 120), titleEdited: true }) }

export function Menu({ c, onShare, label, icon, className, align = 'right' }: { c: Row; onShare: () => void; label: string; icon?: React.ReactNode; className?: string; align?: 'left' | 'right' }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null); const box = useRef<HTMLDivElement>(null); const btn = useRef<HTMLButtonElement>(null); const update = useChat.getState().update
  const close = () => { setAt(null); btn.current?.focus() }
  useEffect(() => { if (!at) return; box.current?.querySelector('button')?.focus(); const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null) }; document.addEventListener('pointerdown', out); return () => document.removeEventListener('pointerdown', out) }, [at])
  const item = (icon: React.ReactNode, text: string, run: () => unknown, danger = false) => <button type="button" role="menuitem" onClick={() => { close(); void run() }} className={cx('flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-[13.5px] hover:bg-surface-2', danger && 'text-[#b4506a]')}>{icon}{text}</button>
  const open = () => { const r = btn.current!.getBoundingClientRect(); setAt(at ? null : { x: Math.max(8, Math.min(innerWidth - 218, align === 'right' ? r.right - 210 : r.left)), y: Math.min(r.bottom + 4, innerHeight - 290) }) }
  return <>
    <button ref={btn} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={!!at} onClick={open} className={className ?? 'grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-3 hover:text-ink'}>{icon ?? <MoreHorizontal size={16} />}</button>
    {at && createPortal(<div ref={box} role="menu" aria-label={label} style={{ left: at.x, top: at.y }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); close() } else if (/^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); const b = [...box.current!.querySelectorAll('button')]; b[(b.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus() } }} className="fixed z-[80] w-[210px] rounded-2xl border border-line chat-solid p-1.5 shadow-2xl">
      {item(c.pinned ? <PinOff size={15} /> : <Pin size={15} />, c.pinned ? 'Unpin' : 'Pin', () => update(c.id, { pinned: c.pinned ? undefined : true }))}
      {item(<Pencil size={15} />, 'Rename', () => askRename(c))}
      {item(<Folder size={15} />, c.folder ? 'Change folder' : 'Put in a folder', async () => { const f = await askText(c.folder ? 'Change folder' : 'Put in a folder', { body: c.folder ? `Now in “${c.folder}”. Give another name to move it.` : 'Chats with the same folder name are kept together.', placeholder: 'Folder name', yes: 'Move' }); if (f?.trim()) await update(c.id, { folder: f.trim().slice(0, 40) }) })}
      {c.folder && item(<Folder size={15} />, 'Take out of folder', () => update(c.id, { folder: undefined }))}
      {item(<Download size={15} />, 'Share or export', onShare)}
      {item(c.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />, c.archived ? 'Move back to recent' : 'Archive', () => update(c.id, { archived: c.archived ? undefined : true }))}
      {item(<Trash2 size={15} />, 'Delete', () => askDelete(c), true)}
    </div>, document.body)}
  </>
}

export function Sidebar({ onClose, onChosen }: { onClose: () => void; /** On a phone the list closes once a chat is chosen. */ onChosen: () => void }) {
  const history = useChat((s) => s.history); const cur = useChat((s) => s.conversationId); const keep = useApp((s) => s.settings.agentHistory)
  const [q, setQ] = useState(''); const [hits, setHits] = useState<Map<string, string> | null>(null); const [showOld, setShowOld] = useState(false); const [most, setMost] = useState(80); const [sharing, setSharing] = useState<{ c: Row; m: ChatMessage[] } | null>(null)
  useEffect(() => {
    const want = q.trim().toLowerCase(); if (!want) { setHits(null); return }
    let live = true; const t = setTimeout(() => { void (async () => {
      const found = new Map<string, string>()
      for (const c of history) { if (!live) return; if (c.title.toLowerCase().includes(want)) found.set(c.id, ''); else { const m = (await listMessages(c.id)).find((x) => x.text.toLowerCase().includes(want)); if (m) { const flat = plainText(m.text).replace(/\s+/g, ' '); const at = Math.max(0, flat.toLowerCase().indexOf(want)); found.set(c.id, `${at > 24 ? '…' : ''}${flat.slice(Math.max(0, at - 24), at + 60)}`) } } }
      if (live) setHits(found)
    })() }, 160)
    return () => { live = false; clearTimeout(t) }
  }, [q, history])
  const sections = useMemo(() => {
    if (hits) return [['Search results', history.filter((c) => hits.has(c.id))]] as [string, Row[]][]
    const live = history.filter((c) => !c.archived); const out: [string, Row[]][] = []; const add = (k: string, c: Row) => { const s = out.find(([n]) => n === k); if (s) s[1].push(c); else out.push([k, [c]]) }
    live.filter((c) => c.pinned).forEach((c) => add('Pinned', c)); [...new Set(live.filter((c) => c.folder && !c.pinned).map((c) => c.folder!))].sort().forEach((f) => live.filter((c) => c.folder === f && !c.pinned).forEach((c) => add(`Folder: ${f}`, c)))
    live.filter((c) => !c.pinned && !c.folder).slice(0, most).forEach((c) => add(groupOf(c.updatedAt), c)); return out
  }, [history, hits, most])
  const old = history.filter((c) => c.archived); const plain = history.filter((c) => !c.archived && !c.pinned && !c.folder).length
  const row = (c: Row) => (
    <li key={c.id} className="chat-item group relative">
      <div className={cx('flex items-center rounded-xl pr-1', c.id === cur ? 'bg-surface-2' : 'hover:bg-surface-2/60')}>
        <button type="button" aria-current={c.id === cur ? 'true' : undefined} onClick={() => { void useChat.getState().openConversation(c.id); onChosen() }} className="min-w-0 flex-1 px-3 py-2 text-left"><span className="block truncate text-[13.5px]">{c.title}</span>{hits?.get(c.id) && <span className="block truncate text-[11.5px] text-muted">{hits.get(c.id)}</span>}</button>
        <Menu c={c} label={`Options for ${c.title}`} onShare={() => void listMessages(c.id).then((m) => setSharing({ c, m }))} />
      </div>
    </li>
  )
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1.5 p-2.5 pt-[max(10px,env(safe-area-inset-top))]">
        <button type="button" onClick={() => { void useChat.getState().newChat(); onChosen() }} className="flex h-10 flex-1 items-center gap-2.5 rounded-full border border-line bg-surface px-4 text-[13.5px] font-medium hover:bg-surface-2"><SquarePen size={16} className="text-accent" />New chat</button>
        <button type="button" onClick={onClose} aria-label="Close chat list" className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><PanelLeftClose size={18} /></button>
      </div>
      <label className="relative mx-2.5 mb-1 block"><Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats" placeholder="Search chats" className="h-10 w-full rounded-full bg-surface-2 pl-10 pr-3 text-[13.5px] outline-none focus-visible:ring-1 focus-visible:ring-accent" /></label>
      <nav aria-label="Chats" className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
        {!keep && <p className="mt-2 rounded-xl bg-surface-2 p-2.5 text-[12.5px] text-muted">Chat history is off, so new chats aren’t saved. You can change this in Settings → Assistant.</p>}
        {sections.map(([name, rows]) => rows.length > 0 && <section key={name} aria-label={name}><h2 className="px-3 pb-1 pt-3.5 text-[11.5px] font-medium text-muted">{name}</h2><ul className="space-y-0.5">{rows.map(row)}</ul></section>)}
        {!hits && plain > most && <button type="button" onClick={() => setMost(most + 200)} className="mt-2 w-full rounded-xl py-2 text-[13px] text-accent hover:bg-surface-2">Show more</button>}
        {hits && !hits.size && <p className="px-3 pt-4 text-[13px] text-muted">No chat has “{q.trim()}” in its name or messages.</p>}
        {!hits && !history.length && keep && <p className="px-3 pt-4 text-[13px] text-muted">Your chats will be listed here once you send a message.</p>}
        {!hits && old.length > 0 && <section aria-label="Archived"><button type="button" aria-expanded={showOld} onClick={() => setShowOld(!showOld)} className="mt-3 flex w-full items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] text-muted hover:bg-surface-2"><ChevronRight size={14} className={cx('transition-transform', showOld && 'rotate-90')} />Archived ({old.length})</button>{showOld && <ul className="space-y-0.5">{old.map(row)}</ul>}</section>}
      </nav>
      {sharing && createPortal(<ShareDialog chat={sharing.c} messages={sharing.m} onClose={() => setSharing(null)} />, document.body)}
    </div>
  )
}
