import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Clock } from 'lucide-react'
import { Board } from '@/components/Board'
import { DailyChallenges } from '@/components/game-hub/DailyChallenges'
import { Badge, Card, Progress, cx } from '@/components/ui'
import { GAMES, gameById, mastery } from '@/games/registry'
import { bestText } from '@/games/format'
import { fmtTime } from '@/games/shared/finish'
import { listSaves, listStats } from '@/db/games'
import { getActiveGame, getDaily, listGames, dayKey } from '@/db/db'
import type { DailyStats, GameRecord, GameSave, GameStats } from '@/db/types'
import { levelFromXp } from '@/lib/progress'
import { useApp } from '@/store/app'
import { fmtAgo } from './logic'
import { previewFor } from './previews'
import { START_FEN } from '@/lib/chessUtils'

/** Section 2 — Games & Brain Training, embedded in the home dashboard. */
export function GamesSection() {
  const profile = useApp((s) => s.profile)!
  const settings = useApp((s) => s.settings)
  const patchSettings = useApp((s) => s.patchSettings)
  const [stats, setStats] = useState<Map<string, GameStats>>(new Map())
  const [saves, setSaves] = useState<Map<string, GameSave>>(new Map())
  const [chess, setChess] = useState<{ active?: GameRecord; finished: number }>({ finished: 0 })
  const [today, setToday] = useState<DailyStats | null>(null)

  useEffect(() => { void (async () => {
    setStats(new Map((await listStats()).map((s) => [s.gameId, s])))
    setSaves(new Map((await listSaves()).filter((s) => s.status === 'active' && !s.key.includes(':daily:')).map((s) => [s.gameId, s])))
    setChess({ active: await getActiveGame(), finished: (await listGames()).filter((g) => g.status === 'finished').length })
    setToday(await getDaily(dayKey()))
  })() }, [])

  const visible = GAMES.filter((g) => !settings.hiddenGames.includes(g.id))
  const selected = gameById(settings.homeGame && visible.some((g) => g.id === settings.homeGame) ? settings.homeGame : 'chess')!
  const st = stats.get(selected.id), save = saves.get(selected.id)
  const isChess = selected.id === 'chess'
  const completed = isChess ? chess.finished : st?.completed ?? 0
  const m = mastery(completed)
  const preview = useMemo(() => (!isChess && save ? previewFor({ id: selected.id, state: save.state }) : null), [isChess, save, selected.id])
  const resumable = isChess ? !!chess.active : !!save
  const route = isChess ? (chess.active?.mode === 'local' ? '/versus' : '/play') : selected.route
  const recent = [...stats.values()].filter((s) => s.lastAt && visible.some((g) => g.id === s.gameId)).sort((a, b) => b.lastAt - a.lastAt).slice(0, 4)
  const others = visible.filter((g) => g.id !== selected.id)
  const lv = levelFromXp(profile.xp)
  const todayMin = Math.round((today?.practiceMs ?? 0) / 60000)
  const Icon = selected.icon

  return (
    <section aria-labelledby="games-heading" data-testid="games-section">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div><h2 id="games-heading" className="text-[19px] font-semibold tracking-tight">Games &amp; Brain Training</h2><p className="hidden text-[13px] text-muted sm:block">A short break for your mind — pick up where you left off.</p></div>
        <Link to="/hub" className="tint t-games inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition active:scale-95">Explore all games <ArrowRight size={14} /></Link>
      </div>

      {/* Game selector */}
      <div className="hide-scrollbar mb-3 max-w-full overflow-x-auto pb-1" role="tablist" aria-label="Choose a game">
        <div className="flex w-max gap-2">
          {visible.map((g) => (
            <button key={g.id} role="tab" aria-selected={g.id === selected.id} onClick={() => void patchSettings({ homeGame: g.id })}
              className={cx('flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition', g.id === selected.id ? 'bg-ink text-bg shadow-sm' : 'tint t-games hover:brightness-95')}>
              <g.icon size={16} strokeWidth={1.75} />{g.name}
            </button>
          ))}
        </div>
      </div>

      {/* Selected game */}
      <Card className="glass grid grid-cols-1 items-center gap-4 p-4 md:grid-cols-[180px_1fr] md:gap-6 md:p-5" data-testid="selected-game">
        <div className="mx-auto w-40 md:w-full" aria-hidden>
          {isChess ? <div className="pointer-events-none"><Board fen={chess.active?.fen ?? START_FEN} orientation={chess.active?.playerColor === 'b' ? 'black' : 'white'} compact label="Chess preview" /></div>
            : preview?.node ? <div className="aspect-square w-full">{preview.node}</div>
            : <div className="grid aspect-square w-full place-items-center rounded-3xl bg-surface-2 text-accent"><Icon size={56} strokeWidth={1.25} /></div>}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h3 className="text-[19px] font-semibold tracking-tight sm:text-2xl">{selected.name}</h3>{resumable ? <Badge tone="gold">Unfinished session</Badge> : <Badge>No saved session</Badge>}</div>
          <p className="mt-1 hidden text-[14px] text-muted sm:block">{selected.blurb}</p>
          <p className="mt-2 text-[13px] text-muted">{isChess ? (chess.active ? `${Math.ceil(chess.active.sans.length / 2)} moves played · ${chess.active.fen.split(' ')[1] === 'w' ? 'White' : 'Black'} to move` : 'Intelligence runs entirely on your device.') : save ? `${preview?.line ?? 'In progress'} · saved ${fmtAgo(save.updatedAt, Date.now())}` : 'Your progress for this game is saved separately.'}</p>
          <div className="mt-3 grid max-w-md grid-cols-3 gap-1.5 text-[12px]">
            <div className="rounded-xl bg-surface-2 px-2.5 py-1.5"><div className="text-muted">Best</div><div className="font-medium tabular-nums">{bestText(selected, st, profile.rating)}</div></div>
            <div className="rounded-xl bg-surface-2 px-2.5 py-1.5"><div className="text-muted">Completed</div><div className="font-medium tabular-nums">{completed}</div></div>
            <div className="rounded-xl bg-surface-2 px-2.5 py-1.5"><div className="text-muted">Mastery</div><div className="font-medium tabular-nums">{m.tier}/5</div></div>
          </div>
          <Progress className="mt-3 max-w-md h-1" value={m.pct} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to={route}><span className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-6 text-[14px] font-medium text-bg transition active:scale-[.97]" data-testid="play-selected">{resumable ? 'Continue' : 'Play'} {selected.name}<ArrowRight size={16} /></span></Link>
          </div>
          {isChess && <div className="hide-scrollbar -mx-1 mt-3 overflow-x-auto px-1"><div className="flex w-max gap-1.5" role="group" aria-label="Chess shortcuts">{[['/puzzles', 'Puzzles'], ['/openings', 'Openings'], ['/learn', 'Lessons'], ['/coach', 'AI Coach'], ['/versus', 'Pass & Play'], ['/games', 'History']].map(([to, l]) => <Link key={to} to={to} className="tint t-chess rounded-full px-3 py-1.5 text-[12px] font-medium">{l}</Link>)}</div></div>}
        </div>
      </Card>

      {/* Recently played + other games */}
      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <Card className="p-5">
          <h3 className="mb-3 flex items-center gap-2 text-[15px] font-semibold tracking-tight"><Clock size={16} className="text-accent" />Recently played</h3>
          {recent.length === 0 ? <p className="text-sm text-muted">Games you play will show up here.</p> : (
            <ul className="space-y-1">{recent.map((r) => { const g = gameById(r.gameId)!; return (
              <li key={r.gameId}><button onClick={() => void patchSettings({ homeGame: g.id })} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-surface-2/70"><g.icon size={16} strokeWidth={1.75} className="text-accent" /><span className="flex-1 text-sm">{g.name}</span><span className="text-xs text-muted">{fmtAgo(r.lastAt, Date.now())}</span></button></li>) })}</ul>
          )}
        </Card>
        <Card className="p-5">
          <h3 className="mb-3 text-[15px] font-semibold tracking-tight">Other games</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {others.map((g) => (
              <button key={g.id} onClick={() => void patchSettings({ homeGame: g.id })} aria-label={`Select ${g.name}`} className="flex items-center gap-2.5 rounded-2xl bg-surface-2/70 px-3 py-2.5 text-left text-sm transition hover:bg-surface-2">
                <g.icon size={16} strokeWidth={1.75} className="shrink-0 text-accent" /><span className="min-w-0 flex-1 truncate">{g.name}</span>{saves.has(g.id) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" title="Unfinished session" />}
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* Daily brain challenges + training progress */}
      <div className="mt-5 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <DailyChallenges compact />
        <Card className="p-6">
          <h3 className="mb-4 text-[15px] font-semibold tracking-tight">Training progress</h3>
          <div className="flex items-baseline justify-between text-sm"><span className="text-muted">Today’s goal</span><span className="tabular-nums"><b>{todayMin}</b> / {settings.dailyGoalMinutes} min</span></div>
          <Progress className="mt-2" value={(todayMin / settings.dailyGoalMinutes) * 100} />
          <ul className="mt-5 space-y-2 text-sm"><li className="flex justify-between"><span className="text-muted">Learning level</span><b>Level {lv.level}</b></li><li className="flex justify-between"><span className="text-muted">Games completed</span><b className="tabular-nums">{[...stats.values()].reduce((a, s) => a + s.completed, 0) + chess.finished}</b></li><li className="flex justify-between"><span className="text-muted">Time in games</span><b className="tabular-nums">{fmtTime([...stats.values()].reduce((a, s) => a + s.totalMs, 0))}</b></li></ul>
          <Link to="/progress" className="mt-4 inline-block text-[13px] text-accent hover:underline">See full progress</Link>
        </Card>
      </div>
    </section>
  )
}
