import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { Button } from './ui'

/** In-app replacements for window.confirm / window.prompt, so nothing ever shows the browser's own dialog. */
type Req =
  | { id: number; kind: 'confirm'; title: string; body?: string; yes: string; danger: boolean; done: (v: boolean) => void }
  | { id: number; kind: 'text'; title: string; body?: string; yes: string; placeholder?: string; done: (v: string | null) => void }

const useDialogs = create<{ queue: Req[] }>(() => ({ queue: [] }))
let seq = 0
const push = (r: Req) => useDialogs.setState((s) => ({ queue: [...s.queue, r] }))
const pop = (id: number) => useDialogs.setState((s) => ({ queue: s.queue.filter((q) => q.id !== id) }))

export function askConfirm(title: string, o: { body?: string; yes?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((done) => push({ id: ++seq, kind: 'confirm', title, body: o.body, yes: o.yes ?? 'Confirm', danger: o.danger ?? false, done }))
}
/** Resolves to the typed text (may be empty), or null when cancelled. */
export function askText(title: string, o: { body?: string; yes?: string; placeholder?: string } = {}): Promise<string | null> {
  return new Promise((done) => push({ id: ++seq, kind: 'text', title, body: o.body, yes: o.yes ?? 'OK', placeholder: o.placeholder, done }))
}

export function DialogHost() {
  const req = useDialogs((s) => s.queue[0])
  if (!req) return null
  return createPortal(<One key={req.id} req={req} />, document.body)
}

function One({ req }: { req: Req }) {
  const [text, setText] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const cancel = () => { if (req.kind === 'confirm') req.done(false); else req.done(null); pop(req.id) }
  const accept = () => { if (req.kind === 'confirm') req.done(true); else req.done(text.trim()); pop(req.id) }
  const cancelRef = useRef(cancel); cancelRef.current = cancel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); cancelRef.current() } }
    window.addEventListener('keydown', onKey, true)
    if (req.kind === 'confirm') box.current?.querySelector<HTMLButtonElement>('[data-primary]')?.focus()
    return () => window.removeEventListener('keydown', onKey, true)
  }, [req.kind])
  return (
    <div className="fixed inset-0 z-[95] grid place-items-center bg-black/30 p-4 backdrop-blur-sm" onMouseDown={cancel}>
      <div ref={box} role="alertdialog" aria-modal="true" aria-label={req.title} onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-[380px] rounded-3xl border border-line bg-surface p-5 shadow-2xl">
        <h2 className="min-w-0 break-words text-[16px] font-semibold leading-snug text-ink">{req.title}</h2>
        {req.body && <p className="mt-1.5 break-words text-[13.5px] leading-relaxed text-muted">{req.body}</p>}
        {req.kind === 'text' && (
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={req.placeholder}
            onKeyDown={(e) => { if (e.key === 'Enter') accept() }}
            className="mt-3 h-10 w-full rounded-xl border border-line bg-surface-2 px-3 text-sm text-ink outline-none focus:border-accent" />
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={cancel}>Cancel</Button>
          <Button data-primary variant={req.kind === 'confirm' && req.danger ? 'danger' : 'primary'} onClick={accept}>{req.yes}</Button>
        </div>
      </div>
    </div>
  )
}
