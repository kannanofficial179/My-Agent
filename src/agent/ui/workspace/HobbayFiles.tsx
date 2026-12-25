import { useEffect, useState } from 'react'
import { Button, Empty, Modal, Spinner } from '@/components/ui'
import { bytes } from '@/lib/storageUsage'
import { listSharedFiles } from '@/share/history'
import { allFiles, blobOf } from '@/files/storage'
import { usePA } from '@/pa/store'
import { lockedOf } from '@/privacy/store'
import type { ChatFile } from '@/files/types'
import { KindIcon } from './FileCard'

interface Item { key: string; name: string; from: string; at: number; size?: number; kind: ChatFile['kind']; get: () => Promise<File | null> }
const OK = /\.(pdf|docx|pptx|xlsx|csv|txt|md|png|jpe?g|webp|gif|bmp)$/i
const kindOf = (n: string): ChatFile['kind'] => (/\.(png|jpe?g|webp|gif|bmp)$/i.test(n) ? 'image' : /\.(xlsx|csv)$/i.test(n) ? 'xlsx' : /\.pptx$/i.test(n) ? 'pptx' : 'txt')

/** What is already in Hobbay on this device: files from other chats, files made here, files received, and notes (unless Notes is locked). */
export function HobbayFiles({ onClose, onPick }: { onClose: () => void; onPick: (f: File[]) => void }) {
  const [items, setItems] = useState<Item[] | null>(null); const [q, setQ] = useState(''); const [on, setOn] = useState<Set<string>>(new Set()); const [error, setError] = useState(''); const notes = usePA((s) => s.notes)
  useEffect(() => { let live = true; void (async () => {
    const chat = [...new Map((await allFiles()).filter((f) => f.status === 'ready').map((f) => [f.hash, f])).values()].map((f): Item => ({ key: `c${f.id}`, name: f.name, from: f.origin === 'generated' ? 'Made by Bobo' : 'From a chat', at: f.at, size: f.size, kind: f.kind, get: async () => { const b = await blobOf(f); return b ? new File([b], f.name, { type: f.mime }) : null } }))
    const got = (await listSharedFiles()).filter((f) => OK.test(f.name)).map((f): Item => ({ key: `s${f.id}`, name: f.name, from: `Received from ${f.from}`, at: f.at, size: f.size, kind: kindOf(f.name), get: async () => new File([f.blob], f.name, { type: f.mime }) }))
    const mine = lockedOf(['notes']).length ? [] : notes.map((n): Item => ({ key: `n${n.id}`, name: n.title || 'Untitled note', from: 'Note', at: n.updatedAt, kind: 'txt', get: async () => new File([`${n.title}\n\n${n.body}`], `${(n.title || 'Note').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60)}.txt`, { type: 'text/plain' }) }))
    if (live) setItems([...chat, ...got, ...mine].sort((a, b) => b.at - a.at))
  })().catch((e) => { if (live) { setItems([]); setError(`Your files couldn’t be listed: ${e instanceof Error ? e.message : String(e)}`) } }); return () => { live = false } }, [notes])
  const shown = items?.filter((i) => `${i.name} ${i.from}`.toLowerCase().includes(q.toLowerCase().trim()))
  const flip = (k: string) => setOn((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n })
  return (
    <Modal open onClose={onClose} title="Add from Hobbay">
      {items === null ? <Spinner label="Looking…" /> : items.length === 0 ? <Empty title="Nothing to add yet">Files you add to chats, documents Bobo makes, files you receive and your notes will be listed here.</Empty> : <>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search your files" placeholder="Search your files" className="mb-2 h-10 w-full rounded-full border border-line bg-surface px-4 text-[14px] outline-none focus:border-accent" />
        <ul className="max-h-[44dvh] space-y-0.5 overflow-y-auto">{shown!.slice(0, 200).map((i) => <li key={i.key}><label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2"><input type="checkbox" checked={on.has(i.key)} onChange={() => flip(i.key)} className="h-4 w-4 accent-[var(--accent)]" /><span className="text-accent"><KindIcon kind={i.kind} /></span><span className="min-w-0"><span className="block truncate text-[13.5px]">{i.name}</span><span className="block text-[11.5px] text-muted">{[i.from, i.size ? bytes(i.size) : '', new Date(i.at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ')}</span></span></label></li>)}</ul>
        {!shown!.length && <p className="py-4 text-center text-[13px] text-muted">Nothing matches “{q}”.</p>}
        <div className="mt-3 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!on.size} onClick={async () => { const f = await Promise.all(items.filter((i) => on.has(i.key)).map((i) => i.get())); const ok = f.filter((x): x is File => !!x); if (ok.length < f.length) setError('One of these files is no longer on this device.'); if (ok.length) onPick(ok) }}>Add {on.size || ''}</Button></div></>}
      {error && <p role="alert" className="mt-2 text-[12.5px] text-[#b4506a]">{error}</p>}
    </Modal>
  )
}
