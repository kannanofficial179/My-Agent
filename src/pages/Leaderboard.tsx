import { useEffect, useState } from 'react'
import { Trophy, Cloud, WifiOff, Crown, Medal } from 'lucide-react'
import { Badge, Button, Card, PageHeader } from '@/components/ui'
import { listGames, listPuzzleAttempts, listTraining } from '@/db/db'
import type { GameRecord, PuzzleAttempt, TrainingSession } from '@/db/types'
import { LEVELS } from '@/engine/difficulty'
import { useApp } from '@/store/app'
import { outcomeFor } from '@/lib/stats'

export default function Leaderboard() {
  const profile = useApp((s) => s.profile)!
  const [games, setGames] = useState<GameRecord[]>([])
  const [attempts, setAttempts] = useState<PuzzleAttempt[]>([])
  const [training, setTraining] = useState<TrainingSession[]>([])
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => { void Promise.all([listGames(), listPuzzleAttempts(), listTraining()]).then(([g, a, t]) => { setGames(g); setAttempts(a); setTraining(t) }) }, [])
  useEffect(() => { const u = () => setOnline(true), d = () => setOnline(false); addEventListener('online', u); addEventListener('offline', d); return () => { removeEventListener('online', u); removeEventListener('offline', d) } }, [])

  const ladder = LEVELS.map((l) => {
    const vs = games.filter((g) => g.mode === 'ai' && (g.playerColor === 'w' ? g.black.levelId : g.white.levelId) === l.id && g.status === 'finished')
    const w = vs.filter((g) => outcomeFor(g) === 'win').length, lo = vs.filter((g) => outcomeFor(g) === 'loss').length, dr = vs.filter((g) => outcomeFor(g) === 'draw').length
    return { l, w, lo, dr, n: vs.length }
  })
  const bestRush = Math.max(0, ...training.filter((t) => t.module === 'puzzle-rush').map((t) => t.correct))
  const solved = new Set(attempts.filter((a) => a.solved).map((a) => a.puzzleId)).size
  const records = [
    { label: 'Highest local rating', value: profile.ratingPeak },
    { label: 'Current local rating', value: profile.rating },
    { label: 'Puzzle rating', value: profile.puzzleRating },
    { label: 'Best puzzle streak', value: profile.puzzleStreak.best },
    { label: 'Best timed puzzle run', value: bestRush },
    { label: 'Distinct puzzles solved', value: solved },
    { label: 'Longest learning streak (days)', value: profile.streak.best },
    { label: 'Total XP', value: profile.xp },
  ]
  const beaten = ladder.filter((x) => x.w > 0).at(-1)

  return (
    <div>
      <PageHeader title="Leaderboard" subtitle="Your personal ladder. Rankings against other people would need an online service — see the note below." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center gap-2"><Crown className="text-accent" size={20} /><h2 className="text-xl font-semibold">Personal records</h2></div>
          <ul className="divide-y divide-line">{records.map((r) => <li key={r.label} className="flex justify-between py-2.5 text-sm"><span className="text-muted">{r.label}</span><b className="tabular-nums">{r.value}</b></li>)}</ul>
        </Card>
        <Card>
          <div className="mb-4 flex items-center gap-2"><Trophy className="text-accent" size={20} /><h2 className="text-xl font-semibold">AI ladder</h2>{beaten && <Badge tone="gold">Highest beaten: {beaten.l.name}</Badge>}</div>
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-muted"><th className="pb-2">Level</th><th className="pb-2">W</th><th className="pb-2">D</th><th className="pb-2">L</th><th className="pb-2" /></tr></thead>
            <tbody>{ladder.map(({ l, w, lo, dr }) => <tr key={l.id} className="border-t border-line"><td className="py-2">{l.id}. {l.name}</td><td className="text-good">{w}</td><td>{dr}</td><td className="text-bad">{lo}</td><td className="text-right">{w > 0 && <Medal size={16} className="inline text-accent" aria-label="Beaten" />}</td></tr>)}</tbody></table></div>
        </Card>
      </div>
      <Card className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">{online ? <Cloud className="mt-0.5 text-muted" /> : <WifiOff className="mt-0.5 text-warn" />}<div><div className="font-medium">Online leaderboards <Badge tone="warn">Optional · not enabled</Badge></div><p className="max-w-xl text-sm text-muted">{online ? 'Global rankings would require an online service. GRANDMASTER AI stays fully local by default, so no data leaves your device.' : 'You are offline — and that is fine. All local features, including this page, keep working.'}</p></div></div>
        <Button disabled>Join online ranking — coming later</Button>
      </Card>
    </div>
  )
}
