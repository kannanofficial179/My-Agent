import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, Segmented } from '@/components/ui'
import { dayKey } from '@/db/db'
import type { ActivityDay, ActivityKind } from '@/db/types'
import { listActivity } from '@/lib/activity'

const KINDS: [ActivityKind, string, string][] = [['music', 'Music', '#8b7cd8'], ['movie', 'Movies', '#c4808f'], ['serial', 'Serials', '#c8a96a'], ['other', 'Other videos', '#8aa896']]
const text = (ms: number) => { if (ms > 0 && ms < 60_000) return '<1 min'; const m = Math.round(ms / 60_000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min` }
const total = (d: ActivityDay[], k: ActivityKind) => d.reduce((n, x) => n + x[k], 0)

export function EntertainmentCard() {
  const [all, setAll] = useState<ActivityDay[]>([]); const [range, setRange] = useState<1 | 7 | 30>(1)
  useEffect(() => { const load = () => void listActivity().then(setAll); load(); const t = setInterval(load, 15_000); return () => clearInterval(t) }, [])
  const days = Array.from({ length: Math.max(range, 7) }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return dayKey(d) }).reverse()
  const byDay = new Map(all.map((a) => [a.day, a]))
  const inRange = days.slice(-range).map((d) => byDay.get(d)).filter(Boolean) as ActivityDay[]
  const video = total(inRange, 'movie') + total(inRange, 'serial') + total(inRange, 'other')
  const items = new Map<string, { title: string; ms: number }>()
  for (const d of inRange) for (const [id, it] of Object.entries(d.items)) items.set(id, { title: it.title, ms: (items.get(id)?.ms ?? 0) + it.ms })
  const top = [...items.values()].sort((a, b) => b.ms - a.ms).slice(0, 5)
  const chart = days.map((d) => ({ day: d.slice(5), ...Object.fromEntries(KINDS.map(([k, label]) => [label, Math.round((byDay.get(d)?.[k] ?? 0) / 6000) / 10])) }))
  return (
    <Card className="space-y-4" aria-label="Entertainment activity">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">Music &amp; video time</h2><Segmented<1 | 7 | 30> label="Period" value={range} onChange={setRange} options={[{ value: 1, label: 'Today' }, { value: 7, label: '7 days' }, { value: 30, label: '30 days' }]} /></div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[...KINDS.map(([k, label]) => [label, total(inRange, k)] as const), ['All video', video] as const, ['Total entertainment', video + total(inRange, 'music')] as const].map(([label, ms]) => <div key={label} className="rounded-2xl bg-surface-2 p-3"><dt className="text-xs text-muted">{label}</dt><dd className="text-lg font-semibold">{text(ms)}</dd></div>)}
      </dl>
      {all.length === 0 ? <p className="text-sm text-muted">Nothing recorded yet. Time is counted while something is actually playing.</p> : <>
        <div className="h-44" aria-label="Daily trend in minutes">
          <ResponsiveContainer width="100%" height="100%"><BarChart data={chart}><XAxis dataKey="day" tick={{ fontSize: 11 }} /><YAxis width={32} tick={{ fontSize: 11 }} /><Tooltip />{KINDS.map(([, label, color]) => <Bar key={label} dataKey={label} stackId="a" fill={color} isAnimationActive={false} />)}</BarChart></ResponsiveContainer>
        </div>
        {top.length > 0 && <div><h3 className="mb-1 text-sm font-semibold">Most played</h3><ol className="space-y-1 text-sm">{top.map((t, i) => <li key={i} className="flex justify-between gap-3"><span className="truncate">{t.title}</span><span className="shrink-0 text-muted">{text(t.ms)}</span></li>)}</ol></div>}
      </>}
      <Link to="/streaming?tab=history" className="inline-block text-sm text-accent">Viewing history</Link>
    </Card>
  )
}
