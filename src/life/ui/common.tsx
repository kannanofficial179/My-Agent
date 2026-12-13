import type { ReactNode } from 'react'
import { cx } from '@/components/ui'
import { DAY_LABELS } from '@/pa/logic'
import type { Frequency } from '../types'

export const FREQUENCY_LABEL: Record<Frequency, string> = { daily: 'Every day', weekdays: 'Weekdays', weekly: 'Once a week', custom: 'Chosen days' }
export const describeSchedule = (f: Frequency, days: number[]) => (f === 'custom' ? [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY_LABELS[d]).join(' ') : f === 'weekly' && days.length ? `Every ${DAY_LABELS[days[0]]}` : FREQUENCY_LABEL[f])

/** Weekday toggles, Monday first. */
export function WeekdayPicker({ value, onChange, single }: { value: number[]; onChange: (d: number[]) => void; single?: boolean }) {
  return (
    <div role="group" aria-label="Weekdays" className="flex flex-wrap gap-1.5">
      {[1, 2, 3, 4, 5, 6, 0].map((d) => {
        const on = value.includes(d)
        return <button key={d} type="button" aria-pressed={on} onClick={() => onChange(single ? [d] : on ? value.filter((x) => x !== d) : [...value, d])} className={cx('h-9 min-w-11 rounded-full px-3 text-[13px] font-medium transition', on ? 'bg-ink text-bg' : 'bg-surface-2 text-muted hover:text-ink')}>{DAY_LABELS[d]}</button>
      })}
    </div>
  )
}

/** A thin ring for a 0–100 value. */
export function Ring({ pct, size = 72, children }: { pct: number; size?: number; children?: ReactNode }) {
  const r = (size - 8) / 2, c = 2 * Math.PI * r
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={`${pct}% complete`}>
      <svg width={size} height={size} className="-rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={5} /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent)" strokeWidth={5} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, pct) / 100)} className="transition-[stroke-dashoffset] duration-500 motion-reduce:transition-none" /></svg>
      <div className="absolute text-center text-[15px] font-semibold tabular-nums">{children ?? `${pct}%`}</div>
    </div>
  )
}

export const PRIORITY_LABEL = { low: 'Low', normal: 'Normal', high: 'High' } as const
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')
