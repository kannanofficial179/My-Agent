import { Link } from 'react-router-dom'
import { Star } from 'lucide-react'
import { Badge, Card, Progress, cx } from '@/components/ui'
import { mastery, type GameDef } from '@/games/registry'
import { bestText } from '@/games/format'
import type { GameStats } from '@/db/types'

export function GameCard({ def, stats, fav, resumable, chessRating, chessGames, onFav }: { def: GameDef; stats?: GameStats; fav: boolean; resumable: boolean; chessRating?: number; chessGames?: number; onFav: () => void }) {
  const Icon = def.icon
  const completed = def.id === 'chess' ? chessGames ?? 0 : stats?.completed ?? 0
  const m = mastery(completed)
  return (
    <Card className="group relative flex flex-col gap-4 p-5 transition duration-200 hover:-translate-y-0.5" data-testid={`game-card-${def.id}`}>
      <button onClick={onFav} aria-label={fav ? `Remove ${def.name} from favorites` : `Add ${def.name} to favorites`} aria-pressed={fav} className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink">
        <Star size={17} strokeWidth={1.75} className={cx(fav && 'fill-accent text-accent')} />
      </button>
      <div className="flex items-center gap-3.5">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-surface-2 text-accent"><Icon size={23} strokeWidth={1.6} /></div>
        <div className="min-w-0 pr-8"><div className="truncate text-[17px] font-semibold tracking-tight">{def.name}</div>
          <div className="mt-0.5 flex items-center gap-1" aria-label={`Difficulty ${def.difficulty} of 5`}>{[1, 2, 3, 4, 5].map((d) => <span key={d} className={cx('h-1.5 w-1.5 rounded-full', d <= def.difficulty ? 'bg-accent' : 'bg-surface-3')} />)}</div></div>
      </div>
      <p className="min-h-[40px] text-[14px] leading-snug text-muted">{def.blurb}</p>
      <div className="grid grid-cols-2 gap-2 text-[13px]">
        <div className="rounded-xl bg-surface-2 px-3 py-2"><div className="text-muted">Best</div><div className="font-medium tabular-nums">{bestText(def, stats, chessRating)}</div></div>
        <div className="rounded-xl bg-surface-2 px-3 py-2"><div className="text-muted">Completed</div><div className="font-medium tabular-nums">{completed}</div></div>
      </div>
      <div><div className="mb-1.5 flex justify-between text-[12px] text-muted"><span>Mastery {m.tier}/5</span><span>{m.next ? `${completed}/${m.next}` : 'Complete'}</span></div><Progress className="h-1" value={m.pct} /></div>
      <div className="flex items-center gap-2">
        <Link to={def.route} className="flex-1"><span className="inline-flex h-10 w-full items-center justify-center rounded-full bg-ink text-sm font-medium text-bg transition active:scale-[.98]">{resumable ? 'Resume' : 'Play'}</span></Link>
        {resumable && <Badge tone="gold">Unfinished</Badge>}
      </div>
    </Card>
  )
}
