import { useState } from 'react'
import { CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react'
import { Button, Card } from './ui'
import { appInfo, checkForUpdate, installUpdate, shortSha, type UpdateCheck } from '@/lib/update'

/** Settings card: shows the running version, checks GitHub for newer code, and installs it. */
export function UpdateCard() {
  const [res, setRes] = useState<UpdateCheck | null>(null); const [busy, setBusy] = useState<'check' | 'install' | null>(null)
  const check = async () => { setBusy('check'); setRes(await checkForUpdate()); setBusy(null) }
  const [prog, setProg] = useState<{ pct: number; label: string } | null>(null)
  const install = async () => {
    setBusy('install'); setProg({ pct: 1, label: 'Starting' })
    try { await installUpdate((pct, label) => setProg((p) => ({ pct: Math.max(p?.pct ?? 0, pct), label }))) }
    catch (e) { setProg(null); setBusy(null); setRes({ state: 'error', message: e instanceof Error ? e.message : 'The update could not be installed. Check your connection and try again.' }) }
  }
  return (
    <Card className="space-y-3">
      {prog && (
        <div role="dialog" aria-modal="true" aria-label="Updating" className="fixed inset-0 z-[120] grid place-items-center bg-bg/95 p-6 backdrop-blur">
          <div className="w-full max-w-xs text-center">
            <div className="text-[64px] font-semibold leading-none tracking-tight tabular-nums">{prog.pct}<span className="text-[28px] text-muted">%</span></div>
            <div className="mt-5 h-2 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={prog.pct}><div className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out" style={{ width: `${prog.pct}%` }} /></div>
            <p className="mt-4 text-sm text-muted" role="status">{prog.label}…</p>
            <p className="mt-1 text-xs text-muted">Your data stays on this device.</p>
          </div>
        </div>
      )}
      <div className="flex items-center gap-2"><RefreshCw size={20} className="text-accent" /><h2 className="text-xl font-semibold">App updates</h2></div>
      <p className="text-sm text-muted">Version {appInfo.commit ? shortSha(appInfo.commit) : 'development'}{appInfo.built ? ` · built ${new Date(appInfo.built).toLocaleString()}` : ''}. Your data stays on this device during an update.</p>
      {res?.state === 'latest' && <p role="status" className="flex items-center gap-2 text-sm text-good"><CheckCircle2 size={16} />You’re on the latest version{res.message ? ` — “${res.message}”` : ''}.</p>}
      {res?.state === 'available' && <p role="status" className="rounded-xl bg-accent/10 p-3 text-sm">A newer version is on GitHub: <b>{res.message || shortSha(res.sha)}</b>{res.date ? ` (${new Date(res.date).toLocaleString()})` : ''}.</p>}
      {res?.state === 'error' && <p role="alert" className="rounded-xl bg-bad/10 p-3 text-sm text-bad">{res.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void check()} disabled={!!busy} icon={busy === 'check' ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}>Check for updates</Button>
        <Button variant="primary" onClick={() => void install()} disabled={!!busy} icon={busy === 'install' ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}>Update app</Button>
      </div>
      <p className="text-xs text-muted">“Update app” downloads the newest published copy of the website and reloads. New GitHub code appears here once your site has been rebuilt from it (the included GitHub Actions workflow does that automatically on every push).</p>
    </Card>
  )
}
