import { useEffect, useState } from 'react'
import { Gauge } from 'lucide-react'
import { Card } from '@/components/ui'
import { allUsage } from '@/lib/apiUsage'

/** Settings → API usage: today's calls from this device against each provider's limit. */
export function ApiUsage() {
  const [rows, setRows] = useState(allUsage)
  useEffect(() => { const t = setInterval(() => setRows(allUsage()), 3000); return () => clearInterval(t) }, [])
  const n = (x: number) => x.toLocaleString()
  return (
    <Card className="divide-y divide-line">
      <div className="pb-3">
        <div className="flex items-center gap-2"><Gauge size={20} className="text-accent" /><h2 className="text-xl font-semibold">API usage today</h2></div>
        <p className="mt-1 text-sm text-muted">Counted on this device since this feature was added. Your other devices use the same limits; each provider’s console shows the real total.</p>
      </div>
      {rows.map(({ service: s, usage: u }) => {
        const share = s.limit ? Math.min(1, u.used / s.limit) : 0
        return (
          <section key={s.id} className="py-3" aria-label={s.name}>
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-[15px] font-semibold">{s.name}</h3>
              <span className="shrink-0 text-sm tabular-nums">{s.limit ? `${n(u.used)} of ${n(s.limit)} ${s.unit}` : `${n(u.used)} ${u.used === 1 ? s.unit.slice(0, -1) : s.unit}`}</span>
            </div>
            {s.limit && <div role="progressbar" aria-label={`${s.name} used`} aria-valuemin={0} aria-valuemax={s.limit} aria-valuenow={u.used} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className={share > 0.8 ? 'h-full bg-bad' : 'h-full bg-accent'} style={{ width: `${share * 100}%` }} /></div>}
            <p className="mt-1 text-[12.5px] text-muted">
              {s.limit ? `${n(Math.max(0, s.limit - u.used))} left. ` : ''}
              {u.left !== undefined && u.of ? `Provider reports ${n(u.left)} of ${n(u.of)} left. ` : ''}
              {u.tokens ? `${n(u.tokens)} tokens. ` : ''}
              {u.failed ? `${n(u.failed)} failed. ` : ''}
              {s.note}
              {s.console && <> <a href={s.console} target="_blank" rel="noreferrer" className="underline">Console</a></>}
            </p>
            {u.limited && <p role="alert" className="mt-1 text-[12.5px] font-medium text-bad">The provider says the limit is reached for now.</p>}
          </section>
        )
      })}
      <p className="pt-3 text-[12.5px] text-muted">Firebase (sign-in and sync) isn’t counted here: see Usage in the <a href="https://console.firebase.google.com" target="_blank" rel="noreferrer" className="underline">Firebase console</a>.</p>
    </Card>
  )
}
