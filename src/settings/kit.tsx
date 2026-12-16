/** The Settings design system. Every Settings page is built from these, so they look and behave alike. */
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { AlertTriangle, Check, ChevronDown, ChevronRight, Loader2, X, type LucideIcon } from 'lucide-react'
import { Button, Modal, cx } from '@/components/ui'
import { dismissSaving, track, useSaving } from './save'

export const fieldClass = 'w-full min-h-11 rounded-xl border border-line bg-bg px-3 py-2 text-[14px] transition focus:border-accent disabled:opacity-60'

/** A titled group. Rows sit in one card, separated by hairlines. */
export function Section({ title, icon: Icon, description, footer, children, className }: { title: string; icon?: LucideIcon; description?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cx('set-in', className)}>
      <div className="mb-2 px-1">
        <h2 id={id} className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">{Icon && <Icon size={18} strokeWidth={1.75} className="text-accent" />}{title}</h2>
        {description && <p className="mt-0.5 text-[13px] leading-snug text-muted">{description}</p>}
      </div>
      <div className="card divide-y divide-line px-4">{children}</div>
      {footer && <p className="mt-2 px-1 text-[12.5px] leading-relaxed text-muted">{footer}</p>}
    </section>
  )
}

function Text({ label, desc, descId, className = 'min-w-0' }: { label: ReactNode; desc?: ReactNode; descId?: string; className?: string }) {
  return <span className={cx('flex-1', className)}><span className="block text-[14px] font-medium">{label}</span>{desc && <span id={descId} className="mt-0.5 block text-[12.5px] leading-snug text-muted">{desc}</span>}</span>
}

/** Label on the left, control on the right; the control wraps below on narrow screens. */
export function Row({ label, desc, children }: { label: ReactNode; desc?: ReactNode; children?: ReactNode }) {
  return <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 py-3"><Text label={label} desc={desc} className="min-w-[min(100%,9rem)]" />{children}</div>
}

export function Switch({ checked, onChange, label, disabled, describedBy }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; describedBy?: string }) {
  return (
    <span className="relative inline-flex shrink-0">
      <input type="checkbox" role="switch" aria-label={label} aria-describedby={describedBy} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer absolute inset-0 z-10 cursor-pointer opacity-0 disabled:cursor-not-allowed" />
      <span aria-hidden className="set-switch" />
    </span>
  )
}

export function Toggle({ label, desc, checked, onChange, disabled }: { label: string; desc?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <label className={cx('flex min-h-[56px] items-center gap-4 py-3', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
      <Text label={label} desc={desc} descId={id} />
      <Switch label={label} checked={checked} onChange={onChange} disabled={disabled} describedBy={desc ? id : undefined} />
    </label>
  )
}

export function Select<T extends string | number>({ label, desc, value, options, onChange, disabled }: { label: string; desc?: ReactNode; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <Row label={label} desc={desc}>
      <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)} className={cx(fieldClass, '!w-auto max-w-full')}>
        {options.map((o) => <option key={String(o.value)} value={o.value}>{o.label}</option>)}
      </select>
    </Row>
  )
}

/** Saves when you leave the field or press Enter, and only if the value is acceptable. */
export function Input({ label, value, onCommit, validate, hint, type = 'text', placeholder, maxLength }: {
  label: string; value: string; onCommit: (v: string) => void; validate?: (v: string) => string; hint?: ReactNode; type?: string; placeholder?: string; maxLength?: number
}) {
  const [draft, setDraft] = useState(value); const [error, setError] = useState('')
  const id = useId()
  useEffect(() => { setDraft(value); setError('') }, [value])
  const commit = () => {
    const v = draft.trim()
    const problem = validate?.(v) ?? ''
    setError(problem)
    if (!problem && v !== value) onCommit(v)
  }
  return (
    <div className="py-3">
      <label className="block text-[14px] font-medium">{label}
        <input type={type} value={draft} placeholder={placeholder} maxLength={maxLength} autoComplete="off" spellCheck={false} autoCapitalize="off"
          aria-invalid={!!error} aria-describedby={error || hint ? id : undefined}
          onChange={(e) => { setDraft(e.target.value); setError('') }} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit() }}
          className={cx(fieldClass, 'mt-1.5 font-normal', error && '!border-bad')} />
      </label>
      {(error || hint) && <p id={id} role={error ? 'alert' : undefined} className={cx('mt-1.5 text-[12.5px]', error ? 'text-bad' : 'text-muted')}>{error ? `${error} Not saved.` : hint}</p>}
    </div>
  )
}

type ActionProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & { onRun: () => unknown; variant?: 'primary' | 'soft' | 'ghost' | 'danger'; icon?: ReactNode; busyLabel?: string; failed?: string }

/** A button for real work: shows it is busy, ignores repeat presses and reports failure. */
export function Action({ onRun, children, icon, busyLabel, failed = 'That didn’t work. Nothing was changed.', disabled, className, variant = 'soft', ...rest }: ActionProps) {
  const [busy, setBusy] = useState(false); const running = useRef(false); const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const run = async () => {
    if (running.current) return
    running.current = true; setBusy(true)
    try { await onRun() }
    catch (e) { await track(() => { throw e }, failed) }
    finally { running.current = false; if (alive.current) setBusy(false) }
  }
  return (
    <Button type="button" {...rest} variant={variant} className={cx('set-btn', className)} disabled={disabled || busy} aria-busy={busy} onClick={() => void run()}
      icon={busy ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" /> : icon}>{busy && busyLabel ? busyLabel : children}</Button>
  )
}

/** A row of related actions at the foot of a section. */
export function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 py-3">{children}</div>
}

export function NavRow({ to, icon: Icon, label, desc, status }: { to: string; icon: LucideIcon; label: string; desc?: string; status?: ReactNode }) {
  return (
    <Link to={to} className="set-nav flex min-h-[60px] items-center gap-3 py-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon size={18} strokeWidth={1.75} /></span>
      <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{label}</span>{desc && <span className="line-clamp-2 text-[12.5px] leading-snug text-muted">{desc}</span>}</span>
      {status && <span className="max-w-[38%] shrink-0 truncate text-[12.5px] text-muted">{status}</span>}
      <ChevronRight size={17} className="shrink-0 text-muted" />
    </Link>
  )
}

const DOT = { good: 'bg-good', bad: 'bg-bad', warn: 'bg-warn', accent: 'bg-accent', muted: 'bg-muted' }
export function Status({ tone = 'muted', children }: { tone?: keyof typeof DOT; children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 text-[13px] font-medium"><span aria-hidden className={cx('size-2 shrink-0 rounded-full', DOT[tone])} />{children}</span>
}

export function Disclosure({ title, hint, children, onOpen }: { title: string; hint?: string; children: ReactNode; onOpen?: () => void }) {
  const [open, setOpen] = useState(false); const id = useId()
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => { if (!open) onOpen?.(); setOpen(!open) }} className="flex min-h-[52px] w-full items-center gap-3 py-2 text-left">
        <Text label={title} desc={hint} />
        <ChevronDown size={18} className={cx('shrink-0 text-muted transition-transform duration-300', open && 'rotate-180')} />
      </button>
      <div id={id} inert={!open} className={cx('grid transition-[grid-template-rows,opacity] duration-300 ease-out', open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}>
        <div className="min-h-0 overflow-hidden"><div className="pb-3 text-[13px] text-muted">{children}</div></div>
      </div>
    </div>
  )
}

/** Says what will be affected and waits for a yes. Stays open, with the reason, if the work fails. */
export function Confirm({ open, title, children, confirmLabel, danger = true, onConfirm, onClose }: {
  open: boolean; title: string; children: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => unknown; onClose: () => void
}) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const running = useRef(false)
  useEffect(() => { if (open) setError('') }, [open])
  const run = async () => {
    if (running.current) return
    running.current = true; setBusy(true); setError('')
    try { await onConfirm(); onClose() }
    catch (e) { console.warn('[settings] action failed', e); setError(e instanceof Error && e.message ? e.message : 'That didn’t work.') }
    finally { running.current = false; setBusy(false) }
  }
  if (!open) return null
  return createPortal(
    <Modal open onClose={() => { if (!running.current) onClose() }} title={title}>
      <div className="text-sm text-muted">{children}</div>
      {error && <p role="alert" className="mt-3 rounded-xl bg-bad/10 p-3 text-sm text-bad">{error}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button className="set-btn" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button className="set-btn" variant={danger ? 'danger' : 'primary'} onClick={() => void run()} disabled={busy} aria-busy={busy} icon={busy ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" /> : undefined}>{confirmLabel}</Button>
      </div>
    </Modal>, document.body)
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <p role="status" className="flex items-center gap-2 py-4 text-[13px] text-muted"><Loader2 size={15} className="animate-spin motion-reduce:animate-none" />{label}</p>
}
export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="py-4 text-center text-[13px] text-muted">{children}</p>
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 py-3 text-[13px] text-bad">
      <AlertTriangle size={16} className="shrink-0" /><span className="min-w-0 flex-1">{message}</span>
      {onRetry && <Button size="sm" className="set-btn" onClick={onRetry}>Try again</Button>}
    </div>
  )
}

/** The small note above the tab bar saying a change was stored, or wasn't. */
export function SaveIndicator() {
  const { state, message } = useSaving()
  if (state === 'idle' || state === 'saving') return null
  return createPortal(
    <div role={state === 'error' ? 'alert' : 'status'} className="pointer-events-none fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+var(--dock,0px)+88px)] z-[80] flex justify-center lg:bottom-8">
      <span className={cx('set-in glass glass-strong pointer-events-auto flex max-w-full items-center gap-2 rounded-2xl px-4 py-2 text-[13px] font-medium', state === 'error' ? 'text-bad' : 'text-good')}>
        {state === 'error' ? <AlertTriangle size={15} className="shrink-0" /> : <Check size={15} className="shrink-0" />}{message}
        {state === 'error' && <button type="button" aria-label="Dismiss" onClick={dismissSaving} className="ml-1 rounded-md p-1"><X size={14} /></button>}
      </span>
    </div>, document.body)
}
