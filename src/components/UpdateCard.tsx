import { useStore } from 'zustand'
import { AlertTriangle, ArrowUpCircle, CheckCircle2, Download, PackageCheck, RefreshCw, RotateCw, WifiOff, type LucideIcon } from 'lucide-react'
import { Button, Card, cx } from './ui'
import { buildNumber, running, shortSha, type Build } from '@/update/build'
import { updater, type Phase, type UpdateState } from '@/update/updater'

type Tone = 'plain' | 'accent' | 'good' | 'bad'
const TONES: Record<Tone, string> = { plain: 'bg-surface-2 text-muted', accent: 'bg-accent/10 text-accent', good: 'bg-good/12 text-good', bad: 'bg-bad/10 text-bad' }
const WORKING: Phase[] = ['checking', 'downloading', 'installing', 'restarting']

function describe({ phase, error }: UpdateState, dev: boolean): { icon: LucideIcon; tone: Tone; title: string; text: string } {
  if (dev) return { icon: PackageCheck, tone: 'plain', title: 'Development copy', text: 'Updates apply to the published app only.' }
  switch (phase) {
    case 'idle': return { icon: PackageCheck, tone: 'plain', title: 'Ready to check', text: 'See whether a newer version has been published.' }
    case 'checking': return { icon: RefreshCw, tone: 'accent', title: 'Checking for updates…', text: 'Asking the website for its latest version.' }
    case 'up-to-date': return { icon: CheckCircle2, tone: 'good', title: 'You’re up to date', text: 'This is the latest published version.' }
    case 'available': return { icon: ArrowUpCircle, tone: 'accent', title: 'Update available', text: 'Update app downloads it while you keep using this one. Nothing restarts until you say so.' }
    case 'downloading': return { icon: Download, tone: 'accent', title: 'Downloading the update…', text: 'You can keep using the app. This can take a while on a slow connection.' }
    case 'ready': return { icon: PackageCheck, tone: 'accent', title: 'Ready to install', text: 'Update now restarts the app. Finish anything you’re typing first.' }
    case 'installing': return { icon: RotateCw, tone: 'accent', title: 'Installing…', text: 'Switching to the new version.' }
    case 'restarting': return { icon: RotateCw, tone: 'good', title: 'Restarting…', text: 'The app will reopen in a moment.' }
    case 'offline': return { icon: WifiOff, tone: 'plain', title: 'You’re offline', text: 'The app keeps working. Updates need an internet connection.' }
    case 'error': return { icon: AlertTriangle, tone: 'bad', title: 'Something went wrong', text: error ?? 'Try again.' }
  }
}

const when = (t: number | string) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', hour12: true })
const label = (b: Build) => [b.version && `v${b.version}`, b.commit && shortSha(b.commit)].filter(Boolean).join(' · ') || 'Unknown'

function Row({ name, value, title }: { name: string; value: string; title?: string }) {
  return <div className="flex items-baseline justify-between gap-4 py-2.5" title={title}><dt className="shrink-0 text-muted">{name}</dt><dd className="min-w-0 break-words text-right font-medium tabular-nums">{value}</dd></div>
}

/** Settings card: the installed version, whether a newer one is published, and installing it. */
export function UpdateCard({ source = updater, dev = !import.meta.env.PROD }: { source?: typeof updater; dev?: boolean }) {
  const s = useStore(source.store)
  const { phase, available } = s
  const { icon: Icon, tone, title, text } = describe(s, dev)
  const working = WORKING.includes(phase)
  const canCheck = !dev && ['idle', 'up-to-date', 'available', 'error'].includes(phase)
  const canUpdate = !dev && (phase === 'available' || phase === 'ready')
  const updateText = phase === 'ready' ? 'Update now' : phase === 'downloading' ? 'Downloading…' : phase === 'installing' || phase === 'restarting' ? 'Updating…' : 'Update app'

  return (
    <Card className="upd-in space-y-4 overflow-hidden">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent/10 text-accent"><ArrowUpCircle size={20} /></span>
        <div className="min-w-0"><h2 className="text-xl font-semibold leading-tight">App updates</h2><p className="text-xs text-muted">Your data stays on this device during an update.</p></div>
      </div>

      <div className="rounded-2xl border border-line p-4">
        <div role={phase === 'error' ? 'alert' : 'status'} aria-live="polite" key={phase} className="upd-in flex items-start gap-3">
          <span className={cx('upd-pop grid size-9 shrink-0 place-items-center rounded-full', TONES[tone])}><Icon size={18} className={cx((phase === 'checking' || phase === 'installing' || phase === 'restarting') && 'animate-spin motion-reduce:animate-none')} /></span>
          <div className="min-w-0"><p className="font-semibold">{title}</p><p className="mt-0.5 text-sm text-muted">{text}</p></div>
        </div>
        {working && <div className="mt-3 h-1 overflow-hidden rounded-full bg-ink/8" role="progressbar" aria-label={title}><div className="upd-bar h-full w-2/5 rounded-full bg-accent" /></div>}
      </div>

      <dl className="divide-y divide-line text-sm">
        <Row name="Installed" value={label(running)} title={[running.commit, running.deployment].filter(Boolean).join(' · ')} />
        {available && <Row name="Available" value={`${label(available)} · ${when(available.builtAt)}`} />}
        {buildNumber(running) && <Row name="Build" value={buildNumber(running)} />}
        {running.builtAt && <Row name="Built" value={when(running.builtAt)} />}
        <Row name="Last checked" value={s.lastChecked ? when(s.lastChecked) : 'Not yet'} />
      </dl>

      <div className="grid gap-2 sm:grid-cols-2">
        <Button size="lg" variant={canUpdate ? 'primary' : 'soft'} className={cx(!canUpdate && !working && 'disabled:opacity-60')} disabled={!canUpdate} icon={<Download size={16} />}
          onClick={() => void (phase === 'ready' ? source.install() : source.download())}>{updateText}</Button>
        <Button size="lg" variant="ghost" className="border border-line" disabled={!canCheck} icon={<RefreshCw size={16} className={cx(phase === 'checking' && 'animate-spin motion-reduce:animate-none')} />}
          onClick={() => void source.check()}>{phase === 'checking' ? 'Checking…' : phase === 'offline' ? 'Retry when online' : phase === 'error' ? 'Try again' : 'Check for updates'}</Button>
      </div>
    </Card>
  )
}
