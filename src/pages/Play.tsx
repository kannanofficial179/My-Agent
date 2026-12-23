import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { getGame } from '@/db/db'
import { Cpu, Play as PlayIcon, Shuffle, Clock, Sparkles } from 'lucide-react'
import { useApp } from '@/store/app'
import { Badge, Button, Card, PageHeader, Segmented, cx } from '@/components/ui'
import { GameScreen } from '@/components/GameScreen'
import { LEVELS, PERSONALITIES, levelById } from '@/engine/difficulty'
import { getActiveGame, putGame, deleteGame } from '@/db/db'
import type { GameRecord } from '@/db/types'
import { TIME_CONTROLS } from '@/lib/game'
import { makeGame, type MatchCfg } from '@/lib/chessMatch'

type Cfg = MatchCfg

export default function Play() {
  const { profile, settings } = useApp()
  const [game, setGame] = useState<GameRecord | null>(null)
  const [resume, setResume] = useState<GameRecord | null>(null)
  const [cfg, setCfg] = useState<Cfg>({ color: 'w', levelId: settings.defaultLevel, personality: settings.defaultPersonality, tcIndex: 0, rated: true })

  const [sp] = useSearchParams()
  useEffect(() => { void getActiveGame().then((g) => setResume(g?.mode === 'ai' ? g : null)) }, [])
  // The assistant (or a link) can open a specific saved match: /play?game=<id>
  useEffect(() => { const id = sp.get('game'); if (id) void getGame(id).then((g) => { if (g && g.mode === 'ai') setGame(g) }) }, [sp])

  const start = async (c: Cfg = cfg) => {
    const color = c.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : c.color
    const g = makeGame(c, color, profile!.name)
    if (resume) await putGame({ ...resume, status: 'finished', result: resume.result, reason: 'resignation' }).catch(() => undefined) // superseded unfinished game is kept in history
    await putGame(g)
    setResume(null); setGame(g)
  }
  const level = levelById(cfg.levelId)
  // the setup page is long and Start is at its end: a game must open at its top, not where Start was
  useEffect(() => { if (game) window.scrollTo({ top: 0 }) }, [game?.id])   // eslint-disable-line react-hooks/exhaustive-deps

  if (game) {
    const lvlId = (game.playerColor === 'w' ? game.black : game.white).levelId ?? cfg.levelId
    const personality = (game.playerColor === 'w' ? game.black : game.white).personality ?? cfg.personality
    const rematch = () => {
      const color = game.status === 'active' ? game.playerColor! : game.playerColor === 'w' ? 'b' : 'w'
      const c: Cfg = { ...cfg, levelId: lvlId, personality, color, rated: cfg.rated }
      if (game.status === 'active') void deleteGame(game.id)
      void start(c)
    }
    return <><PageHeader title="Play vs AI" /><GameScreen key={game.id} initial={game} onNewGame={() => setGame(null)} onRematch={rematch} /></>
  }

  return (
    <div>
      <PageHeader title="AI Arena" />
      {resume && (
        <Card className="mb-6 flex flex-wrap items-center justify-between gap-3 border-gold/30">
          <div><div className="font-medium">Unfinished game</div><div className="text-sm text-muted">vs {(resume.playerColor === 'w' ? resume.black : resume.white).name} · {resume.sans.length} moves played</div></div>
          <div className="flex gap-2">
            <Button variant="gold" icon={<PlayIcon size={16} />} onClick={() => setGame(resume)}>Continue</Button>
            <Button variant="ghost" onClick={async () => { await deleteGame(resume.id); setResume(null) }}>Discard</Button>
          </div>
        </Card>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted"><Cpu size={16} />Difficulty</h2>
            <div className="grid grid-cols-2 gap-2">
              {LEVELS.map((l) => (
                <button key={l.id} onClick={() => setCfg({ ...cfg, levelId: l.id })} aria-pressed={cfg.levelId === l.id}
                  className={cx('rounded-xl border p-2.5 text-left transition sm:p-3', cfg.levelId === l.id ? 'border-accent bg-accent/10' : 'border-line bg-surface-2 hover:bg-surface-3')}>
                  <div className="flex flex-wrap items-center justify-between gap-x-1"><span className="text-[14px] font-medium sm:text-base">{l.id}. {l.name}</span><Badge tone={l.id > 6 ? 'gold' : 'muted'}>~{l.nominal}</Badge></div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-muted sm:text-xs">{l.blurb}</div>
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">Ratings are nominal labels for your local rating only. Intelligence’s strength settings do not map exactly to human Elo.</p>
          </Card>
          <Card>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted"><Sparkles size={16} />Personality</h2>
            <div className="grid grid-cols-2 gap-2">
              {PERSONALITIES.map((p) => (
                <button key={p.id} onClick={() => setCfg({ ...cfg, personality: p.id })} aria-pressed={cfg.personality === p.id}
                  className={cx('rounded-xl border p-2.5 text-left transition sm:p-3', cfg.personality === p.id ? 'border-accent bg-accent/10' : 'border-line bg-surface-2 hover:bg-surface-3')}>
                  <div className="text-[14px] font-medium sm:text-base">{p.name}</div><div className="text-[11.5px] leading-snug text-muted sm:text-xs">{p.blurb}</div>
                </button>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">Personalities only choose between sound engine candidate moves. Every move remains fully legal.</p>
          </Card>
        </div>
        <Card className="h-fit space-y-5 lg:sticky lg:top-24">
          <div>
            <div className="mb-2 text-sm text-muted">You play</div>
            <Segmented value={cfg.color} onChange={(color) => setCfg({ ...cfg, color })} label="Colour" options={[{ value: 'w', label: 'White' }, { value: 'random', label: <span className="flex items-center gap-1"><Shuffle size={13} />Random</span> }, { value: 'b', label: 'Black' }]} />
          </div>
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-sm text-muted"><Clock size={14} />Time control</div>
            <div className="flex flex-wrap gap-1.5">
              {TIME_CONTROLS.map((t, i) => (
                <button key={t.label} onClick={() => setCfg({ ...cfg, tcIndex: i })} aria-pressed={cfg.tcIndex === i} className={cx('rounded-lg px-3 py-1.5 text-xs transition', cfg.tcIndex === i ? 'bg-accent text-white' : 'bg-surface-2 text-muted hover:text-ink')}>{t.label}</button>
              ))}
            </div>
          </div>
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-surface-2 p-3">
            <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={cfg.rated} onChange={(e) => setCfg({ ...cfg, rated: e.target.checked })} />
            <span className="text-sm"><b>Rated game</b><br /><span className="text-xs text-muted">Updates your local rating. Hints, undo and live engine evaluation are disabled.</span></span>
          </label>
          <div className="rounded-2xl bg-surface-2 p-3 text-sm"><div className="text-muted">Opponent</div><div className="font-medium">{level.name} · {PERSONALITIES.find((p) => p.id === cfg.personality)?.name}</div></div>
          <div className="hidden lg:block"><Button variant="gold" size="lg" className="w-full" icon={<PlayIcon size={18} />} onClick={() => start()}>Start game</Button></div>
        </Card>
      </div>
      {/* On a phone Start is always on screen, above the tab bar and clear of the assistant button */}
      <div className="sticky bottom-[calc(76px+env(safe-area-inset-bottom))] z-20 mt-4 lg:hidden">
        <div className="glass flex items-center gap-2 rounded-2xl p-2 pr-[68px]">
          <div className="min-w-0 flex-1 px-2 text-[12.5px] leading-tight"><div className="text-muted">Opponent</div><div className="truncate font-medium">{level.name} · {PERSONALITIES.find((p) => p.id === cfg.personality)?.name}</div></div>
          <Button variant="gold" aria-label="Start game" icon={<PlayIcon size={16} />} onClick={() => start()}>Start</Button>
        </div>
      </div>
    </div>
  )
}
