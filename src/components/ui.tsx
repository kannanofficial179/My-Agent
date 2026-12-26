import { type ReactNode, type ButtonHTMLAttributes, useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { X } from 'lucide-react'
import { Loader } from './Loader'

export function cx(...c: (string | false | null | undefined)[]) { return c.filter(Boolean).join(' ') }

export function Card({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('card p-5', className)} {...rest}>{children}</div>
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'gold' | 'danger' | 'soft'; size?: 'sm' | 'md' | 'lg'; icon?: ReactNode }
export function Button({ variant = 'soft', size = 'md', icon, className, children, ...rest }: BtnProps) {
  const v = {
    primary: 'bg-ink text-bg hover:opacity-90',
    gold: 'bg-accent text-white hover:bg-accent-2',
    soft: 'bg-surface-2 text-ink hover:bg-surface-3',
    ghost: 'text-muted hover:text-ink hover:bg-surface-2',
    danger: 'bg-bad/10 text-bad hover:bg-bad/15',
  }[variant]
  const s = { sm: 'h-8 px-3.5 text-[13px]', md: 'h-10 px-5 text-sm', lg: 'h-12 px-7 text-[15px]' }[size]
  return (
    <button
      className={cx('inline-flex items-center justify-center gap-2 rounded-full font-medium transition duration-200 active:scale-[.97] disabled:cursor-not-allowed disabled:opacity-40', v, s, className)}
      {...rest}
    >
      {icon}{children}
    </button>
  )
}

export function Badge({ children, tone = 'muted', className }: { children: ReactNode; tone?: 'muted' | 'accent' | 'gold' | 'good' | 'bad' | 'warn'; className?: string }) {
  const t = {
    muted: 'bg-surface-2 text-muted', accent: 'bg-accent/10 text-accent', gold: 'bg-gold/12 text-accent',
    good: 'bg-good/12 text-good', bad: 'bg-bad/10 text-bad', warn: 'bg-warn/12 text-warn',
  }[tone]
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium', t, className)}>{children}</span>
}

export function Progress({ value, tone = 'accent', className }: { value: number; tone?: 'accent' | 'gold' | 'good'; className?: string }) {
  const bg = { accent: 'bg-accent', gold: 'bg-accent', good: 'bg-good' }[tone]
  return (
    <div className={cx('h-1.5 overflow-hidden rounded-full bg-surface-3', className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <motion.div className={cx('h-full rounded-full', bg)} initial={false} animate={{ width: `${Math.max(0, Math.min(100, value))}%` }} transition={{ duration: 0.5 }} />
    </div>
  )
}

export function Stat({ label, value, sub, icon, tone }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: 'gold' | 'good' | 'bad' }) {
  return (
    <Card className="flex flex-col gap-2.5 p-5">
      <div className="flex items-center justify-between text-[13px] text-muted">{label}<span className="opacity-70">{icon}</span></div>
      <div className={cx('text-[28px] font-semibold leading-none tracking-tight tabular-nums', tone === 'gold' && 'text-accent', tone === 'good' && 'text-good', tone === 'bad' && 'text-bad')}>{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </Card>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap">
      <div className="flex min-w-0 max-w-full items-center gap-3">
        <span aria-hidden className="h-7 w-1.5 shrink-0 rounded-full bg-gradient-to-b from-accent to-accent/30" />
        <div className="min-w-0">
          <h1 className="truncate text-[26px] font-semibold leading-tight tracking-tight sm:text-[30px]">{title}</h1>
          {subtitle && <p className="mt-0.5 line-clamp-2 text-[13px] text-muted sm:line-clamp-1">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>}
    </div>
  )
}

export function Segmented<T extends string | number>({ value, options, onChange, label, grid }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label?: string; grid?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx(grid ? 'grid w-full grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 sm:grid-cols-4' : 'inline-flex flex-wrap gap-0.5 rounded-full bg-surface-2 p-1')}>
      {options.map((o) => (
        <button
          key={String(o.value)} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={cx(grid ? 'rounded-lg px-2 py-2.5 text-center' : 'rounded-full px-3.5 py-1.5', 'text-[13px] font-medium transition', o.value === value ? 'bg-bg text-ink shadow-sm ring-1 ring-[var(--line)]' : 'text-muted hover:text-ink')}
        >{o.label}</button>
      ))}
    </div>
  )
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  // Keep the latest onClose without re-running the effect: callers pass inline functions, and re-running it on every
  // keystroke used to pull focus off the text field (closing the phone keyboard after each letter).
  const closeRef = useRef(onClose); closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', onKey)
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus()   // an autoFocus field keeps focus
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/25 p-3 pt-[max(12px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-sm sm:p-4" onMouseDown={onClose}>
      <motion.div
        ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        onMouseDown={(e) => e.stopPropagation()}
        className={cx('glass glass-strong max-h-[86dvh] w-full overflow-auto rounded-3xl p-5 outline-none sm:p-6', wide ? 'max-w-2xl' : 'max-w-md')}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="min-w-0 break-words text-xl font-semibold leading-snug">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="shrink-0 rounded-lg p-1 text-muted hover:text-ink"><X size={18} /></button>
        </div>
        {children}
      </motion.div>
    </div>
  )
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-line px-6 py-12 text-center">
      {icon && <div className="text-muted">{icon}</div>}
      <div className="font-medium">{title}</div>
      {children && <div className="max-w-sm text-sm text-muted">{children}</div>}
    </div>
  )
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-sm text-muted" role="status">
      <Loader size={18} />
      {label}
    </div>
  )
}

/** A page that is still loading: the sign and its words in the middle of the space the page will fill. `full` is for before the menus are there. */
export function PageLoader({ label, full }: { label: string; full?: boolean }) {
  return (
    <div role="status" className={cx('flex flex-col items-center justify-center gap-6 text-center text-sm text-muted', full ? 'h-dvh' : 'min-h-[calc(100dvh-152px)] lg:min-h-[calc(100dvh-88px)]')}>
      <Loader size={44} />
      {label}
    </div>
  )
}
