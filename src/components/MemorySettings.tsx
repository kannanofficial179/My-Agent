import { useCallback, useEffect, useState } from 'react'
import { Brain, Clock, Trash2 } from 'lucide-react'
import type { Memory } from '@/db/types'
import { Button } from '@/components/ui'
import { deleteMemory, listMemories, putMemory, updateMemory } from '@/agent/memory'
import { cancelPending, pendingRequest } from '@/agent/followUp'
import type { Pending } from '@/agent/context'
import { useApp } from '@/store/app'
import { Action, Confirm, EmptyState, ErrorState, Loading, Section, Toggle, fieldClass } from '@/settings/kit'
import { saveSettings, track } from '@/settings/save'

export function MemorySettings() {
  const [items, setItems] = useState<Memory[] | null>(null); const [pending, setPending] = useState<Pending>(); const [text, setText] = useState('')
  const [error, setError] = useState(''); const [forget, setForget] = useState<Memory | null>(null)
  const learn = useApp((s) => s.settings.learnPrefs)
  const load = useCallback(async () => {
    try { setItems(await listMemories()); setPending(await pendingRequest()); setError('') } catch { setError('Memories couldn’t be read.') }
  }, [])
  useEffect(() => { void load() }, [load])
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); const v = text.trim(); if (!v) return
    if (await track(() => putMemory({ kind: 'fact', key: v.slice(0, 60), value: v, source: 'you' }), 'That couldn’t be saved. Your text is still here.')) { setText(''); await load() }
  }
  const edit = async (m: Memory, field: HTMLInputElement) => {
    const v = field.value.trim()
    if (!v) { field.value = m.value; return }   // emptying a line doesn't delete it; the Delete button does
    if (v === m.value) return
    if (await track(() => updateMemory(m.id, { value: v, key: m.key === m.value.slice(0, 60) ? v.slice(0, 60) : m.key }))) await load()
    else field.value = m.value
  }
  return (
    <>
      <Section title="What Bobo remembers" icon={Brain} footer="Saved on this device. Edit a line and tap elsewhere to keep the change. Don’t put passwords or keys here.">
        <Toggle label="Learn my language preference automatically" checked={learn} onChange={(learnPrefs) => void saveSettings({ learnPrefs })} />
        {error ? <ErrorState message={error} onRetry={() => void load()} />
          : !items ? <Loading />
            : !items.length ? <EmptyState>Nothing yet. Say “remember that I prefer Hindi songs”.</EmptyState>
              : <ul className="divide-y divide-line">
                {items.map((m) => (
                  <li key={m.id} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <input aria-label={`Memory: ${m.key}`} defaultValue={m.value} maxLength={400} className={fieldClass} onBlur={(e) => void edit(m, e.target)} />
                      <span className="mt-1 block px-1 text-[11.5px] text-muted">{m.source === 'learned' ? 'Learned by Bobo' : 'Added by you'}</span>
                    </div>
                    <Button variant="ghost" className="set-btn !px-3" aria-label={`Delete ${m.key}`} onClick={() => setForget(m)} icon={<Trash2 size={15} />} />
                  </li>
                ))}
              </ul>}
        <form onSubmit={add} className="flex gap-2 py-3">
          <input aria-label="New memory" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add something to remember" className={fieldClass} maxLength={400} />
          <Button className="set-btn" variant="primary" type="submit" disabled={!text.trim()}>Save</Button>
        </form>
      </Section>

      <Section title="Unfinished request" icon={Clock}>
        {pending ? <div className="space-y-2 py-3">
          <p className="text-sm">“{pending.request}”</p>
          <p className="text-[12.5px] text-muted">{pending.error}</p>
          <p className="text-[12.5px] text-muted">Kept for a day. Say “try again” once the problem is fixed.</p>
          <Action onRun={async () => { await cancelPending(); await load() }}>Cancel it</Action>
        </div> : <EmptyState>Nothing is waiting.</EmptyState>}
      </Section>

      <Confirm open={!!forget} title="Delete this memory?" confirmLabel="Delete" onClose={() => setForget(null)}
        onConfirm={async () => { if (forget) await deleteMemory(forget.id); await load() }}>
        Bobo will forget “{forget?.value}”.
      </Confirm>
    </>
  )
}
