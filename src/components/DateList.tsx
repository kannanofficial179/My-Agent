import { CalendarDays, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui'

export interface LabelledDate { label: string; date: string }
const field = 'h-10 rounded-xl border border-line bg-surface-2 px-3 text-sm outline-none transition focus:border-accent'

/** A list of dates with a label each. Each date is chosen from the browser's calendar, never typed by hand. */
export function DateList({ value, onChange, labelPlaceholder = 'Birthday' }: { value: LabelledDate[]; onChange: (v: LabelledDate[]) => void; labelPlaceholder?: string }) {
  const set = (i: number, patch: Partial<LabelledDate>) => onChange(value.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  return (
    <div className="space-y-2">
      {value.map((d, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <input value={d.label} onChange={(e) => set(i, { label: e.target.value })} placeholder={labelPlaceholder} aria-label={`Label for date ${i + 1}`} className={`${field} min-w-0 flex-1 basis-32`} />
          <div className="relative">
            <CalendarDays size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input type="date" value={d.date} onChange={(e) => set(i, { date: e.target.value })} aria-label={`Date ${i + 1}`} className={`${field} w-[10.5rem] pl-9`} />
          </div>
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Remove date ${i + 1}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><X size={15} /></button>
        </div>
      ))}
      <Button type="button" size="sm" icon={<Plus size={14} />} onClick={() => onChange([...value, { label: '', date: '' }])}>Add a date</Button>
    </div>
  )
}
