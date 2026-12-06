import { useEffect, useState } from 'react'
import { Star, Gamepad2, GraduationCap, Trash2 } from 'lucide-react'
import { Badge, Button, Card, Modal, Segmented, cx } from '@/components/ui'
import { CAT_LABEL, GAMES, type Cat, type GameDef } from '@/games/registry'
import { listStats, resetChessData, resetGameData } from '@/db/games'
import type { GameStats } from '@/db/types'
import { useApp } from '@/store/app'

function Row({ label, desc, children }: { label: string; desc?: string; children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="text-sm">{label}{desc && <span className="block text-xs text-muted">{desc}</span>}</span>{children}</div>
}
function Switch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="relative inline-flex cursor-pointer items-center">
      <input type="checkbox" role="switch" aria-label={label} checked={value} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="h-6 w-11 rounded-full bg-surface-3 transition peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" aria-hidden />
    </label>
  )
}

/** Settings for the multi-game platform: launch game, favorites/visibility, game defaults, training goals, per-game data. */
export function GameSettings() {
  const { settings: s, patchSettings, notify } = useApp()
  const [stats, setStats] = useState<Map<string, GameStats>>(new Map())
  const [reset, setReset] = useState<GameDef | null>(null)
  const load = () => listStats().then((r) => setStats(new Map(r.map((x) => [x.gameId, x]))))
  useEffect(() => { void load() }, [])

  const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const visible = GAMES.filter((g) => !s.hiddenGames.includes(g.id))
  const doReset = async () => {
    if (!reset) return
    if (reset.id === 'chess') { await resetChessData(); await useApp.getState().reload() } else await resetGameData(reset.id)
    notify({ title: `${reset.name} progress reset`, kind: 'success' }); setReset(null); await load()
  }

  return (
    <>
      <Card className="divide-y divide-line">
        <h2 className="flex items-center gap-2 pb-3 text-xl font-semibold"><Gamepad2 size={20} className="text-accent" />General</h2>
        <Row label="Default game on launch" desc="Opens this game when you start the app. Choose Dashboard to land on the home screen.">
          <select value={s.defaultGame} onChange={(e) => patchSettings({ defaultGame: e.target.value })} aria-label="Default game on launch" className="h-10 rounded-xl border border-line bg-surface-2 px-3 text-sm">
            <option value="dashboard">Dashboard</option>
            {visible.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </Row>
        <Row label="Language" desc="More languages are not available yet."><select disabled aria-label="Language" className="h-10 rounded-xl border border-line bg-surface-2 px-3 text-sm opacity-70"><option>English</option></select></Row>
      </Card>

      <Card className="divide-y divide-line">
        <h2 className="pb-3 text-xl font-semibold">Game preferences</h2>
        <div className="py-3">
          <div className="mb-2 text-sm">Games</div>
          <p className="mb-3 text-xs text-muted">Star the games you play most. Hidden games disappear from the Hub and the switcher but keep their saved progress.</p>
          <ul className="space-y-1.5" aria-label="Game visibility and favorites">
            {GAMES.map((g) => (
              <li key={g.id} className="flex items-center gap-3 rounded-2xl bg-surface-2/60 px-3 py-2">
                <g.icon size={17} strokeWidth={1.75} className="text-accent" /><span className={cx('flex-1 text-sm', s.hiddenGames.includes(g.id) && 'text-muted line-through')}>{g.name}</span>
                <button aria-label={`${s.favorites.includes(g.id) ? 'Remove' : 'Add'} ${g.name} ${s.favorites.includes(g.id) ? 'from' : 'to'} favorites`} aria-pressed={s.favorites.includes(g.id)} onClick={() => patchSettings({ favorites: toggleIn(s.favorites, g.id) })} className="grid h-8 w-8 place-items-center rounded-full hover:bg-surface-3"><Star size={16} className={cx(s.favorites.includes(g.id) && 'fill-accent text-accent')} /></button>
                <Switch label={`Show ${g.name}`} value={!s.hiddenGames.includes(g.id)} onChange={(v) => { if (g.id === 'chess' && !v) return; patchSettings({ hiddenGames: v ? s.hiddenGames.filter((x) => x !== g.id) : [...s.hiddenGames, g.id], defaultGame: !v && s.defaultGame === g.id ? 'dashboard' : s.defaultGame }) }} />
              </li>
            ))}
          </ul>
        </div>
        <Row label="Default difficulty" desc="Starting level for new sessions in puzzle and quiz games."><Segmented value={s.gameDifficulty} onChange={(gameDifficulty) => patchSettings({ gameDifficulty })} label="Default difficulty" options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} /></Row>
        <Row label="Timed mode" desc="Show timers. Off hides them for a calmer, untimed experience."><Switch label="Timed mode" value={s.timed} onChange={(timed) => patchSettings({ timed })} /></Row>
        <Row label="Hints enabled" desc="Turn off to disable hint buttons in every game."><Switch label="Hints enabled" value={s.hints} onChange={(hints) => patchSettings({ hints })} /></Row>
        <Row label="Game sounds" desc="Sound effects in the games (also needs Sound effects above)."><Switch label="Game sounds" value={s.gameSound} onChange={(gameSound) => patchSettings({ gameSound })} /></Row>
      </Card>

      <Card className="divide-y divide-line">
        <h2 className="flex items-center gap-2 pb-3 text-xl font-semibold"><GraduationCap size={20} className="text-accent" />Training</h2>
        <Row label="Daily training goal" desc="Minutes per day across all games."><div className="flex items-center gap-3"><input type="range" min={5} max={120} step={5} value={s.dailyGoalMinutes} onChange={(e) => patchSettings({ dailyGoalMinutes: Number(e.target.value) })} aria-label="Daily goal in minutes" className="w-40 accent-[var(--accent)]" /><b className="w-16 text-right text-sm tabular-nums">{s.dailyGoalMinutes} min</b></div></Row>
        <div className="py-3"><div className="mb-2 text-sm">Preferred categories</div>
          <div className="flex flex-wrap gap-1.5">{(Object.keys(CAT_LABEL) as Cat[]).map((c) => <button key={c} aria-pressed={s.preferredCategories.includes(c)} onClick={() => patchSettings({ preferredCategories: toggleIn(s.preferredCategories, c) })} className={cx('rounded-full px-3.5 py-1.5 text-[13px] font-medium transition', s.preferredCategories.includes(c) ? 'bg-accent text-white' : 'bg-surface-2 text-muted hover:text-ink')}>{CAT_LABEL[c]}</button>)}</div>
        </div>
        <Row label="Gentle training reminder" desc="Shows a quiet in-app note in the evening if your daily goal isn't met yet. No push notifications — nothing leaves your device."><Switch label="Training reminder" value={s.reminders} onChange={(reminders) => patchSettings({ reminders })} /></Row>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-xl font-semibold">Game data</h2>
        <p className="text-sm text-muted">Reset the progress of a single game without touching the others.</p>
        <ul className="divide-y divide-line">
          {GAMES.map((g) => { const st = stats.get(g.id); return (
            <li key={g.id} className="flex items-center gap-3 py-2.5">
              <g.icon size={17} strokeWidth={1.75} className="text-accent" /><span className="flex-1 text-sm">{g.name}</span>
              <Badge>{g.id === 'chess' ? 'games, puzzles, ratings' : `${st?.played ?? 0} played`}</Badge>
              <Button size="sm" variant="ghost" onClick={() => setReset(g)} icon={<Trash2 size={14} />}>Reset</Button>
            </li>) })}
        </ul>
      </Card>

      <Modal open={!!reset} onClose={() => setReset(null)} title={`Reset ${reset?.name} progress?`}>
        <p className="text-sm text-muted">{reset?.id === 'chess' ? 'This permanently deletes every saved chess game and analysis, puzzle, opening and lesson progress, coach conversations, and resets your local chess and puzzle ratings.' : 'This permanently deletes the saved session, statistics, best scores and local leaderboard for this game.'} Other games are not affected. Export a backup first if you might want this data.</p>
        <div className="mt-5 flex justify-end gap-2"><Button onClick={() => setReset(null)}>Cancel</Button><Button variant="danger" onClick={doReset}>Reset {reset?.name}</Button></div>
      </Modal>
    </>
  )
}
