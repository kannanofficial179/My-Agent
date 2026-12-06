import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Circle, ArrowRight } from 'lucide-react'
import { Card, Progress } from '@/components/ui'
import { DAILY_TYPES } from '@/games/registry'
import { gameById } from '@/games/registry'
import { dayKey, listPuzzleAttempts } from '@/db/db'
import { listDailyChallenges } from '@/db/games'
import type { DailyChallengeRow } from '@/db/types'
import { dailyPuzzle } from '@/data/puzzles'
import { fmtTime } from '@/games/shared/finish'
import { dayStr } from '@/lib/stats'

export interface DailyStatus { type: string; done: boolean; timeMs?: number; accuracy?: number }

export async function loadDailyStatus(date = dayKey()): Promise<DailyStatus[]> {
  const rows = await listDailyChallenges(date)
  const byType = new Map<string, DailyChallengeRow>(rows.map((r) => [r.type, r]))
  const attempts = await listPuzzleAttempts()
  const dp = dailyPuzzle()
  const chess = attempts.find((a) => a.puzzleId === dp.id && a.solved && dayStr(new Date(a.at)) === date)
  return DAILY_TYPES.map((d) => d.type === 'chess'
    ? { type: d.type, done: !!chess, timeMs: chess?.timeMs, accuracy: chess ? (chess.hints ? 0.5 : 1) : undefined }
    : { type: d.type, done: !!byType.get(d.type)?.done, timeMs: byType.get(d.type)?.timeMs, accuracy: byType.get(d.type)?.accuracy })
}

export function DailyChallenges({ compact }: { compact?: boolean }) {
  const [st, setSt] = useState<DailyStatus[]>([])
  useEffect(() => { void loadDailyStatus().then(setSt) }, [])
  const done = st.filter((s) => s.done).length
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-baseline justify-between"><h2 className="text-[15px] font-semibold tracking-tight">Daily brain challenge</h2><span className="text-[13px] text-muted">{done}/{DAILY_TYPES.length} today</span></div>
      <Progress className="mb-3" value={(done / DAILY_TYPES.length) * 100} />
      <ul className={compact ? 'space-y-1' : 'grid grid-cols-[minmax(0,1fr)] gap-2 md:grid-cols-2'}>
        {DAILY_TYPES.map((d) => {
          const s = st.find((x) => x.type === d.type); const g = gameById(d.gameId)!
          const to = d.type === 'chess' ? '/puzzles?mode=daily' : `/g/${d.gameId}?daily=1`
          return (
            <li key={d.type} className="min-w-0"><Link to={to} className="flex min-w-0 items-center gap-3 rounded-2xl bg-surface-2/60 px-3.5 py-2.5 transition hover:bg-surface-2">
              {s?.done ? <CheckCircle2 size={19} className="text-good" /> : <Circle size={19} className="text-muted" />}
              <g.icon size={17} strokeWidth={1.75} className="text-accent" />
              <div className="min-w-0 flex-1"><div className="text-sm font-medium">{d.title}</div><div className="truncate text-[12px] text-muted">{s?.done ? `Done${s.timeMs ? ` · ${fmtTime(s.timeMs)}` : ''}${s.accuracy !== undefined ? ` · ${Math.round(s.accuracy * 100)}% accuracy` : ''}` : d.blurb}</div></div>
              <ArrowRight size={15} className="text-muted" />
            </Link></li>
          )
        })}
      </ul>
    </Card>
  )
}
