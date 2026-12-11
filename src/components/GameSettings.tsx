import { useCallback, useEffect, useState } from 'react'
import { Database, Gamepad2, GraduationCap, SlidersHorizontal, Star, Trash2 } from 'lucide-react'
import { Button, Segmented, cx } from '@/components/ui'
import { GAMES, type GameDef } from '@/games/registry'
import { listStats, resetChessData, resetGameData } from '@/db/games'
import type { GameStats, Settings } from '@/db/types'
import { useApp } from '@/store/app'
import { Confirm, ErrorState, NavRow, Row, Section, Select, Switch, Toggle } from '@/settings/kit'
import { saveSettings } from '@/settings/save'

/** Settings for the multi-game platform: launch game, favorites/visibility, game defaults, training goals, per-game data. */
export function GameSettings() {
  const s = useApp((x) => x.settings); const notify = useApp((x) => x.notify)
  const [stats, setStats] = useState<Map<string, GameStats> | null>(null); const [error, setError] = useState('')
  const [reset, setReset] = useState<GameDef | null>(null)
  const load = useCallback(async () => {
    try { setStats(new Map((await listStats()).map((x) => [x.gameId, x]))); setError('') } catch { setError('Game statistics couldn’t be read.') }
  }, [])
  useEffect(() => { void load() }, [load])

  const set = (p: Partial<Settings>) => void saveSettings(p)
  const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const visible = GAMES.filter((g) => !s.hiddenGames.includes(g.id))
  const doReset = async () => {
    if (!reset) return
    if (reset.id === 'chess') { await resetChessData(); await useApp.getState().reload() } else await resetGameData(reset.id)
    notify({ title: `${reset.name} progress reset`, kind: 'success' }); await load()
  }

  return (
    <>
      <Section title="General" icon={Gamepad2}>
        <Select label="Default game on launch" desc="Opens this game when you start the app. Choose Dashboard to land on the home screen." value={s.defaultGame}
          options={[{ value: 'dashboard', label: 'Dashboard' }, ...visible.map((g) => ({ value: g.id as string, label: g.name }))]} onChange={(defaultGame) => set({ defaultGame })} />
      </Section>

      <Section title="Your games" icon={Star} description="Star the games you play most. Hidden games leave the Hub and the switcher but keep their saved progress.">
        <ul className="divide-y divide-line" aria-label="Game visibility and favorites">
          {GAMES.map((g) => {
            const hidden = s.hiddenGames.includes(g.id); const fav = s.favorites.includes(g.id)
            return (
              <li key={g.id} className="flex min-h-[52px] items-center gap-3 py-2">
                <g.icon size={17} strokeWidth={1.75} className="shrink-0 text-accent" />
                <span className={cx('min-w-0 flex-1 text-sm', hidden && 'text-muted line-through')}>{g.name}{g.id === 'chess' && <span className="ml-2 text-[11.5px] text-muted">always shown</span>}</span>
                <button aria-label={`${fav ? 'Remove' : 'Add'} ${g.name} ${fav ? 'from' : 'to'} favorites`} aria-pressed={fav} onClick={() => set({ favorites: toggleIn(s.favorites, g.id) })} className="grid size-10 shrink-0 place-items-center rounded-xl transition hover:bg-surface-2 active:scale-90"><Star size={16} className={cx(fav && 'fill-accent text-accent')} /></button>
                <Switch label={`Show ${g.name}`} disabled={g.id === 'chess'} checked={!hidden} onChange={(v) => set({ hiddenGames: v ? s.hiddenGames.filter((x) => x !== g.id) : [...s.hiddenGames, g.id], defaultGame: !v && s.defaultGame === g.id ? 'dashboard' : s.defaultGame })} />
              </li>
            )
          })}
        </ul>
      </Section>

      <Section title="Game preferences" icon={SlidersHorizontal}>
        <Row label="Default difficulty" desc="Starting level for new sessions in puzzle and quiz games."><Segmented value={s.gameDifficulty} onChange={(gameDifficulty) => set({ gameDifficulty })} label="Default difficulty" options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} /></Row>
        <Toggle label="Timed mode" desc="Show timers. Off hides them for a calmer, untimed experience." checked={s.timed} onChange={(timed) => set({ timed })} />
        <Toggle label="Hints enabled" desc="Turn off to disable hint buttons in every game." checked={s.hints} onChange={(hints) => set({ hints })} />
        <Toggle label="Game sounds" desc="Sound effects in the games. Sound effects must also be on under Sound & chess." checked={s.gameSound} onChange={(gameSound) => set({ gameSound })} />
        <NavRow to="/settings?s=play" icon={SlidersHorizontal} label="Sound & chess settings" />
      </Section>

      <Section title="Training" icon={GraduationCap}>
        <Row label="Daily training goal" desc="Minutes per day across all games.">
          <div className="flex items-center gap-3"><input type="range" min={5} max={120} step={5} value={s.dailyGoalMinutes} onChange={(e) => set({ dailyGoalMinutes: Number(e.target.value) })} aria-label="Daily goal in minutes" className="w-40 accent-[var(--accent)]" /><b className="w-16 text-right text-sm tabular-nums">{s.dailyGoalMinutes} min</b></div>
        </Row>
        <Toggle label="Gentle training reminder" desc="A quiet in-app note in the evening if your daily goal isn’t met yet. Nothing leaves your device." checked={s.reminders} onChange={(reminders) => set({ reminders })} />
      </Section>

      <Section title="Game data" icon={Database} description="Reset one game’s progress without touching the others.">
        {error && <ErrorState message={error} onRetry={() => void load()} />}
        <ul className="divide-y divide-line">
          {GAMES.map((g) => (
            <li key={g.id} className="flex min-h-[52px] items-center gap-3 py-2">
              <g.icon size={17} strokeWidth={1.75} className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1 text-sm">{g.name}<span className="block text-[11.5px] text-muted">{g.id === 'chess' ? 'Games, puzzles and ratings' : stats ? `${stats.get(g.id)?.played ?? 0} played` : 'Reading…'}</span></span>
              <Button size="sm" variant="ghost" className="set-btn" aria-label={`Reset ${g.name}`} onClick={() => setReset(g)} icon={<Trash2 size={14} />}>Reset</Button>
            </li>
          ))}
        </ul>
      </Section>

      <Confirm open={!!reset} title={`Reset ${reset?.name} progress?`} confirmLabel={`Reset ${reset?.name}`} onClose={() => setReset(null)} onConfirm={doReset}>
        {reset?.id === 'chess' ? 'This permanently deletes every saved chess game and analysis, puzzle, opening and lesson progress, coach conversations, and resets your local chess and puzzle ratings.' : 'This permanently deletes the saved session, statistics, best scores and local leaderboard for this game.'} Other games are not affected. Export a backup first (Settings → Your data) if you might want this back.
      </Confirm>
    </>
  )
}
