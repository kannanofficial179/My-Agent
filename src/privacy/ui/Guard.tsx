import { useEffect, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Lock } from 'lucide-react'
import { Card } from '@/components/ui'
import { MODULES, moduleLabel, type LockId, type ModuleId } from '../modules'
import { enter, leave, lockedOf, useLock } from '../store'
import { LockScreen } from './LockScreen'

interface Props { module?: LockId; /** Extra locks for particular `?tab=` values. */ tabs?: Record<string, ModuleId | ModuleId[]>; children: ReactNode }

/** Stands in front of a page: while locked, the page is not rendered at all. */
export function Guard({ module, tabs, children }: Props) {
  const [params] = useSearchParams()
  const tab = tabs?.[params.get('tab') ?? '']
  const need = [module, ...(Array.isArray(tab) ? tab : [tab])].filter((x): x is LockId => !!x)
  const key = need.join(' ')
  const locked = useLock((s) => lockedOf(need, s).join(' '))
  useEffect(() => {
    const ids = key ? (key.split(' ') as LockId[]) : []
    enter(ids); return () => leave(ids)
  }, [key])
  return locked ? <LockScreen key={locked} ids={locked.split(' ') as LockId[]} /> : <>{children}</>
}

/** For a piece of another page (a Home card): a small placeholder instead of the content. */
export function Private({ modules, children }: { modules: ModuleId[]; children: ReactNode }) {
  const locked = useLock((s) => lockedOf(modules, s).join(' '))
  if (!locked) return <>{children}</>
  const first = MODULES.find((m) => m.id === locked.split(' ')[0])!
  return (
    <Card className="p-4" data-testid="locked-card">
      <Link to={first.path} className="flex items-center gap-2.5 text-[13px] text-muted hover:text-ink"><Lock size={15} className="shrink-0 text-accent" /><span>{moduleLabel(first.id)} is locked</span></Link>
    </Card>
  )
}
