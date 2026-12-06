import { useEffect, useState } from 'react'
import { Play, Trophy, Swords, Puzzle, Target, Brain, Flame, Crown, CalendarCheck, CalendarDays, Medal, LineChart, Gem, BookOpen, GraduationCap, Library, LibraryBig, Zap, Sparkles, HardDriveDownload, TrendingUp, Lock } from 'lucide-react'

const ICONS = { Play, Trophy, Swords, Puzzle, Target, Brain, Flame, Crown, CalendarCheck, CalendarDays, Medal, LineChart, Gem, BookOpen, GraduationCap, Library, LibraryBig, Zap, Sparkles, HardDriveDownload, TrendingUp } as Record<string, typeof Medal>
import { Badge, Card, PageHeader, Progress, cx } from '@/components/ui'
import { listAchievements } from '@/db/db'
import { ACHIEVEMENTS } from '@/lib/progress'
import { useApp } from '@/store/app'

const TIER = { bronze: 'text-[#d19a66] bg-[#d19a66]/15', silver: 'text-[#c0c7d6] bg-[#c0c7d6]/15', gold: 'text-accent bg-gold/15' }

export default function Achievements() {
  const ids = useApp((s) => s.achievementIds)
  const [when, setWhen] = useState<Map<string, number>>(new Map())
  useEffect(() => { void listAchievements().then((r) => setWhen(new Map(r.map((a) => [a.id, a.unlockedAt])))) }, [ids])
  const got = ACHIEVEMENTS.filter((a) => ids.includes(a.id)).length
  return (
    <div>
      <PageHeader title="Achievements" subtitle="Badges reward consistent learning — practising, reviewing and exploring — not only winning." />
      <Card className="mb-6"><div className="flex justify-between text-sm"><span>Unlocked</span><b className="tabular-nums">{got} / {ACHIEVEMENTS.length}</b></div><Progress tone="gold" className="mt-2" value={(got / ACHIEVEMENTS.length) * 100} /></Card>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {ACHIEVEMENTS.map((a) => {
          const on = ids.includes(a.id)
          const Icon = ICONS[a.icon] ?? Medal
          return (
            <Card key={a.id} className={cx('flex items-center gap-4 p-4 transition', !on && 'opacity-55')}>
              <div className={cx('grid h-12 w-12 shrink-0 place-items-center rounded-xl', on ? TIER[a.tier] : 'bg-surface-3 text-muted')}>{on ? <Icon size={22} /> : <Lock size={18} />}</div>
              <div className="min-w-0"><div className="flex items-center gap-2 font-medium">{a.title}<Badge tone={a.tier === 'gold' ? 'gold' : 'muted'}>{a.tier}</Badge></div><div className="text-sm text-muted">{a.desc}</div>{on && when.get(a.id) && <div className="mt-0.5 text-xs text-good">Unlocked {new Date(when.get(a.id)!).toLocaleDateString()}</div>}</div>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
