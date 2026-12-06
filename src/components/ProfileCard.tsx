import { Link } from 'react-router-dom'
import { ChevronRight, Flame } from 'lucide-react'
import { Card } from './ui'
import { useApp } from '@/store/app'
import { levelFromXp, skillTitle } from '@/lib/progress'

/** Settings entry for the profile (name, colour, level) — opens the full Profile page. */
export function ProfileCard() {
  const p = useApp((s) => s.profile); if (!p) return null
  const lv = levelFromXp(p.xp)
  return (
    <Link to="/profile" aria-label="Open profile" className="block">
      <Card className="flex items-center gap-4 transition hover:bg-surface-2/50">
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full text-xl font-semibold text-white" style={{ background: p.color }}>{p.name[0]?.toUpperCase()}</div>
        <div className="min-w-0 flex-1"><div className="truncate text-lg font-semibold">{p.name}</div><div className="text-sm text-muted">Level {lv.level} · {skillTitle(lv.level)}</div></div>
        <div className="flex items-center gap-1 text-sm text-muted" title="Learning streak"><Flame size={14} />{p.streak.current}</div>
        <ChevronRight size={18} className="text-muted" />
      </Card>
    </Link>
  )
}
