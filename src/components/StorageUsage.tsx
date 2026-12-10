import { useCallback, useEffect, useState } from 'react'
import { HardDrive } from 'lucide-react'
import { Button, Card } from '@/components/ui'
import { breakdown, bytes, storageUsage, type Usage } from '@/lib/storageUsage'
import { postersSaved, savePosters } from '@/music/posters'

const percent = (x: number) => (x > 0 && x < 0.001 ? '<0.1%' : `${(x * 100).toFixed(1)}%`)

/** Settings → Your data: how much space is used, how much is left, and by what. Every figure is read from this device. */
export function StorageUsage() {
  const [usage, setUsage] = useState<Usage | null>(null); const [error, setError] = useState('')
  const [covers, setCovers] = useState<{ saved: number; total: number; saving: boolean } | null>(null)
  const load = useCallback(() => {
    setUsage(null); setError('')
    const measure = () => storageUsage().then(setUsage)
    void (async () => {
      await measure()
      const before = await postersSaved()
      setCovers({ ...before, saving: before.saved < before.total })
      // opening this screen finishes saving any covers still missing, then measures again
      await savePosters()
      const after = await postersSaved()
      setCovers({ ...after, saving: false })
      if (after.saved !== before.saved) await measure()
    })().catch((e: unknown) => setError(e instanceof Error ? e.message : 'Storage could not be read.'))
  }, [])
  useEffect(load, [load])
  const b = usage && breakdown(usage)
  return (
    <Card className="space-y-3">
      <div className="flex items-center gap-2"><HardDrive size={20} className="text-accent" /><h2 className="text-xl font-semibold">Storage</h2></div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {!usage && !error && <p className="text-sm text-muted">Measuring…</p>}
      {usage && b && <>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {([['Used', bytes(b.total)], ['Available', b.free === undefined ? 'Not reported' : bytes(b.free)], ['Allowed', usage.allowed === undefined ? 'Not reported' : bytes(usage.allowed)]] as const).map(([label, value]) => (
            <div key={label} className="rounded-xl bg-surface-2 px-2 py-2"><dt className="text-[11px] text-muted">{label}</dt><dd className="text-[15px] font-semibold tabular-nums">{value}</dd></div>
          ))}
        </dl>
        <ul className="divide-y divide-line">
          {b.rows.map((r) => (
            <li key={r.name} className="py-2">
              <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0">{r.name}{r.items > 0 && <span className="text-muted"> · {r.items.toLocaleString()}</span>}</span><span className="shrink-0 tabular-nums">{bytes(r.bytes)} · {percent(r.share)}</span></div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden><div className="h-full rounded-full bg-accent" style={{ width: `${r.share * 100}%` }} /></div>
            </li>
          ))}
        </ul>
        {covers && <p role="status" className="text-[12.5px] text-muted">{!covers.total ? 'No playlist has a poster yet. Posters are found when Music opens with Web Fetch on.' : `${covers.saved} of ${covers.total} poster pictures are saved on this device${covers.saving ? ' · saving the rest…' : covers.saved < covers.total ? '. The rest couldn’t be downloaded just now.' : '.'}`}</p>}
        <p className="text-[12.5px] text-muted">“Allowed” is the limit this browser gives the app, not your device’s free disk space. Sizes are measured from what is stored; the disk may pack it a little differently.</p>
        <Button size="sm" onClick={load}>Measure again</Button>
      </>}
    </Card>
  )
}
