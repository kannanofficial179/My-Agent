import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button, Card, cx } from '@/components/ui'
import { ALLOWANCE, bytes, percent, plural, usageOf } from '../logic'
import type { CloudFile } from '../types'
import { act } from './act'
import { Thumb } from './bits'

const PARTS = [['photo', 'Photos', 'var(--c-remind)'], ['video', 'Videos', 'var(--c-focus)'], ['file', 'Other files', 'var(--c-cal)']] as const
/** Added up from this account's own records, against the space Hobbay gives each account. */
export function Storage({ files, onOpen, onTrash }: { files: CloudFile[]; onOpen: (f: CloudFile) => void; onTrash: () => void }) {
  const u = useMemo(() => usageOf(files), [files]), [sel, setSel] = useState<string[]>([]), chosen = u.largest.filter((f) => sel.includes(f.id))
  const bar = [...PARTS.map(([k, label, c]) => ({ label, c, ...u.by[k] })), { label: 'Trash', c: 'var(--muted)', ...u.trash }]
  return (
    <div className="space-y-4" data-testid="cloud-storage">
      <Card>
        <p className="text-[13px] text-muted">Library usage</p><p className="flex flex-wrap items-baseline justify-between gap-x-4"><span className="text-[32px] font-semibold tracking-tight tabular-nums" data-testid="cloud-used">{bytes(u.total)} <span className="text-[22px] font-medium text-muted">/ {bytes(ALLOWANCE)}</span></span><span className={cx('text-[18px] font-semibold tabular-nums', u.total > ALLOWANCE * 0.9 && 'text-bad')}>{percent(u.total)} used</span></p>
        <p className="text-[13px] text-muted">{plural(u.count, 'file')} in your library · {bytes(Math.max(0, ALLOWANCE - u.total))} free</p>
        <div role="progressbar" aria-label="Storage used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((u.total / ALLOWANCE) * 100))} className="mt-4 flex h-3 gap-[2px] overflow-hidden rounded-full bg-surface-3">{bar.filter((b) => b.size).map((b) => <span key={b.label} style={{ width: `${(b.size / Math.max(ALLOWANCE, u.total)) * 100}%`, background: b.c, minWidth: 4 }} />)}</div>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{bar.map((b) => <div key={b.label}><dt className="flex items-center gap-1.5 text-[12.5px] text-muted"><span className="h-2 w-2 rounded-full" style={{ background: b.c }} />{b.label}</dt><dd className="text-[16px] font-semibold tabular-nums">{bytes(b.size)}</dd><dd className="text-[12px] text-muted">{plural(b.count, b.label === 'Photos' ? 'photo' : b.label === 'Videos' ? 'video' : 'file')}</dd></div>)}</dl>
        {u.trash.count > 0 && <Button size="sm" className="mt-4" icon={<Trash2 size={14} />} onClick={onTrash}>Look through Trash to free {bytes(u.trash.size)}</Button>}
      </Card>
      {u.largest.length > 0 && <Card>
        <div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-[16px] font-semibold">Largest files</h2>{chosen.length > 0 && <Button size="sm" variant="danger" onClick={() => void act.trash(chosen).then((y) => { if (y) setSel([]) })}>Move {bytes(chosen.reduce((n, f) => n + f.size, 0))} to Trash</Button>}</div>
        <ul className="divide-y divide-line">{u.largest.map((f) => <li key={f.id} className="flex items-center gap-3 py-2"><input type="checkbox" aria-label={`Select ${f.name}`} checked={sel.includes(f.id)} onChange={() => setSel((s) => (s.includes(f.id) ? s.filter((x) => x !== f.id) : [...s, f.id]))} className="h-4 w-4 shrink-0 accent-[var(--accent)]" /><button onClick={() => onOpen(f)} className="flex min-w-0 flex-1 items-center gap-3 text-left"><Thumb f={f} plain className="h-10 w-10 shrink-0 rounded-lg" /><span className="min-w-0 flex-1 truncate text-[13.5px]">{f.name}</span><span className={cx('shrink-0 text-[13px] tabular-nums text-muted')}>{bytes(f.size)}</span></button></li>)}</ul>
      </Card>}
    </div>
  )
}
