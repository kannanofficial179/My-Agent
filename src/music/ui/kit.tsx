/** The Music module's shared pieces: one card, one tab bar, one sync line. Type sizes live in index.css (`.m-*`). */
import type { ReactNode } from 'react'
import { Heart } from 'lucide-react'
import { cx } from '@/components/ui'
import { useMusicSync } from '../sync'

export const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">{children}</div>
export const Group = ({ title, children }: { title: string; children: ReactNode }) => <section className="mb-6"><h2 className="m-h2 mb-3">{title}</h2>{children}</section>

export function CollectionCard({ cover, title, kind, meta, favourite, badge, onClick, label, testId }: { cover: ReactNode; title: string; kind: string; meta: string; favourite?: boolean; badge?: ReactNode; onClick: () => void; label?: string; testId?: string }) {
  return (
    <button onClick={onClick} aria-label={label} data-testid={testId} className="card flex w-full min-w-0 flex-col !p-2.5 text-left transition hover:-translate-y-0.5">
      <span className="relative block w-full">
        {cover}
        {favourite && <Heart size={14} aria-label="Favourite" className="absolute right-2 top-2 fill-current text-[#c4808f] drop-shadow" />}
        {badge && <span className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-full bg-ink text-bg shadow-lg">{badge}</span>}
      </span>
      <span className="m-card-title mt-2 block w-full truncate" title={title}>{title}</span>
      <span className="m-meta block w-full truncate">{kind}</span>
      <span className="m-label block w-full truncate">{meta}</span>
    </button>
  )
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex w-full max-w-md gap-0.5 rounded-full bg-surface-2 p-1">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={cx('m-button min-h-[40px] flex-auto whitespace-nowrap rounded-full px-2 transition', o.value === value ? 'bg-bg text-ink shadow-sm ring-1 ring-[var(--line)]' : 'text-muted hover:text-ink')}>{o.label}</button>
      ))}
    </div>
  )
}

/** One quiet line: whether the account has what this device has. */
export function SyncLine() {
  const { state, at, pending, message } = useMusicSync()
  if (state === 'off') return null
  const waiting = pending ? `${pending} change${pending === 1 ? '' : 's'} waiting to sync` : ''
  const text = state === 'syncing' ? 'Syncing…' : state === 'offline' ? `Offline${waiting ? ` · ${waiting}` : ''}` : state === 'error' ? `Sync paused: ${message}` : waiting || `Synced ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true })}`
  return <p role="status" className="m-label line-clamp-2">{text}</p>
}
