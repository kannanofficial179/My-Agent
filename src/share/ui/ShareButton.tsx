import { Share2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui'
import { stage } from '../manager'
import { useShareSettings } from '../settings'
import type { Prepared } from '../serialize'

/** Stages content and opens the Share page. `build` runs on press so nothing is read until the person asks. */
export function useShareAction() {
  const nav = useNavigate(); const on = useShareSettings((s) => s.enabled)
  return { enabled: on, share: async (build: () => Prepared | Promise<Prepared>) => { stage(await build()); nav('/share?go=send') } }
}
export function ShareButton({ build, label = 'Share', size = 'sm' }: { build: () => Prepared | Promise<Prepared>; label?: string; size?: 'sm' | 'md' }) {
  const { enabled, share } = useShareAction()
  if (!enabled) return null
  return <Button size={size} onClick={() => void share(build)} icon={<Share2 size={14} />}>{label}</Button>
}

/** The small icon-only version, for rows and toolbars. */
export function ShareIcon({ build, label, className }: { build: () => Prepared | Promise<Prepared>; label: string; className?: string }) {
  const { enabled, share } = useShareAction()
  if (!enabled) return null
  return <button aria-label={label} title={label} onClick={() => void share(build)} className={className ?? 'grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink'}><Share2 size={15} /></button>
}
