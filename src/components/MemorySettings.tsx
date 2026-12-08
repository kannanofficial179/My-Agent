import { useCallback, useEffect, useState } from 'react'
import type { Memory } from '@/db/types'
import { Button, Card } from '@/components/ui'
import { deleteMemory, listMemories, putMemory, updateMemory } from '@/agent/memory'
import { cancelPending, pendingRequest } from '@/agent/followUp'
import type { Pending } from '@/agent/context'
import { useApp } from '@/store/app'

const field = 'min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 py-2 text-sm'

export function MemorySettings() {
  const [items, setItems] = useState<Memory[] | null>(null); const [pending, setPending] = useState<Pending>(); const [text, setText] = useState('')
  const learn = useApp((s) => s.settings.learnPrefs); const patch = useApp((s) => s.patchSettings)
  const load = useCallback(async () => { setItems(await listMemories()); setPending(await pendingRequest()) }, [])
  useEffect(() => { void load() }, [load])
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); const v = text.trim(); if (!v) return
    await putMemory({ kind: 'fact', key: v.slice(0, 60), value: v, source: 'you' }); setText(''); await load()
  }
  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <h2 className="text-xl font-semibold">What Bobo remembers</h2>
        <p className="text-xs text-muted">Saved on this device. Edit a line and tap elsewhere to keep the change. Don’t put passwords or keys here.</p>
        {items && !items.length && <p className="text-sm text-muted">Nothing yet. Say “remember that I prefer Hindi songs”.</p>}
        <ul className="space-y-2">
          {items?.map((m) => (
            <li key={m.id} className="flex items-center gap-2">
              <input aria-label={`Memory: ${m.key}`} defaultValue={m.value} className={field} onBlur={async (e) => { const v = e.target.value.trim(); if (v && v !== m.value) { await updateMemory(m.id, { value: v, key: m.key === m.value.slice(0, 60) ? v.slice(0, 60) : m.key }); await load() } }} />
              <span className="shrink-0 text-xs text-muted">{m.source === 'learned' ? 'learned' : 'you'}</span>
              <Button aria-label={`Delete ${m.key}`} onClick={async () => { await deleteMemory(m.id); await load() }}>Delete</Button>
            </li>
          ))}
        </ul>
        <form onSubmit={add} className="flex gap-2"><input aria-label="New memory" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add something to remember" className={field} maxLength={400} /><Button variant="primary" type="submit">Save</Button></form>
        <label className="flex items-center justify-between gap-3 text-sm">Learn my language preference automatically<input type="checkbox" checked={learn} onChange={(e) => void patch({ learnPrefs: e.target.checked })} className="h-5 w-5 accent-[var(--accent)]" /></label>
      </Card>
      <Card className="space-y-2">
        <h2 className="text-xl font-semibold">Unfinished request</h2>
        {pending ? <>
          <p className="text-sm">“{pending.request}”</p>
          <p className="text-xs text-muted">{pending.error}</p>
          <p className="text-xs text-muted">Kept for a day. Say “try again” once the problem is fixed.</p>
          <Button onClick={async () => { await cancelPending(); await load() }}>Cancel it</Button>
        </> : <p className="text-sm text-muted">Nothing is waiting.</p>}
      </Card>
    </div>
  )
}
