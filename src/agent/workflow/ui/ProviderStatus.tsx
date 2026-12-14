/** A calm, inline note about the AI provider: what failed, and what still works without it. */
import { Link } from 'react-router-dom'
import { CheckCircle2, CloudOff, RefreshCw, Settings2 } from 'lucide-react'
import { Button, Spinner } from '@/components/ui'

export type Provider =
  | { state: 'checking' }
  | { state: 'retrying' }
  | { state: 'ok' }
  | { state: 'failed' | 'offline'; message: string }

interface Props { status: Provider; hasDraft: boolean; onRetry: () => void; onCancel: () => void; onLocal: () => void }

export function ProviderStatus({ status, hasDraft, onRetry, onCancel, onLocal }: Props) {
  if (status.state === 'checking' || status.state === 'retrying') return (
    <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-2 p-3 text-[13px]">
      <Spinner label={status.state === 'retrying' ? 'Trying your AI provider again…' : 'Asking your AI provider…'} />
      <Button size="sm" variant="ghost" type="button" onClick={onCancel}>Cancel</Button>
    </div>
  )
  if (status.state === 'ok') return <p role="status" className="mt-3 flex items-center gap-2 text-[13px] text-good"><CheckCircle2 size={15} />Planned with your AI provider. Check it before switching it on.</p>
  return (
    <div role="status" aria-label="AI provider status" className="mt-3 rounded-2xl border border-line bg-surface-2/60 p-3.5">
      <div className="flex gap-2.5">
        <CloudOff size={17} className="mt-0.5 shrink-0 text-warn" />
        <div className="min-w-0 text-[13px]">
          <p className="font-semibold">{status.state === 'offline' ? 'You’re offline' : 'AI provider unavailable'}</p>
          <p className="mt-0.5 text-muted">{status.message}</p>
          <p className="mt-1">{hasDraft ? 'Your draft was built on this device and is saved.' : 'Creating automations on this device still works.'}</p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button size="sm" type="button" onClick={onRetry} icon={<RefreshCw size={13} />}>Retry connection</Button>
        <Link to="/settings?s=assistant" className="inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-muted hover:bg-surface-3 hover:text-ink"><Settings2 size={13} />AI settings</Link>
        <Button size="sm" variant="ghost" type="button" onClick={onLocal}>Continue without AI</Button>
      </div>
    </div>
  )
}
