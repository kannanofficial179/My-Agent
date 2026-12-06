import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Undo2 } from 'lucide-react'
import { PageHeader, Segmented, Card, Empty } from '@/components/ui'
import { GameCard } from '@/components/game-hub/GameCard'
import { ReminderBanner } from '@/components/game-hub/ReminderBanner'
import { DailyChallenges } from '@/components/game-hub/DailyChallenges'
import { CAT_LABEL, GAMES, gameById, type Cat } from '@/games/registry'
import { listSaves, listStats } from '@/db/games'
import { getActiveGame, listGames } from '@/db/db'
import type { GameSave, GameStats } from '@/db/types'
import { useApp } from '@/store/app'

type Tab = 'all' | Cat | 'daily' | 'recent' | 'favorites'

export default function Hub() {
  const { settings, profile, patchSettings } = useApp()
  const [tab, setTab] = useState<Tab>('all')
  const [stats, setStats] = useState<Map<string, GameStats>>(new Map())
  const [saves, setSaves] = useState<GameSave[]>([])
  const [chessActive, setChessActive] = useState(false)
  const [chessDone, setChessDone] = useState(0)
  const last = (() => { try { return localStorage.getItem('gm-last-game') } catch { return null } })()

  useEffect(() => { void (async () => {
    setStats(new Map((await listStats()).map((s) => [s.gameId, s])))
    setSaves((await listSaves()).filter((s) => s.status === 'active'))
    setChessActive(!!(await getActiveGame()))
    setChessDone((await listGames()).filter((g) => g.status === 'finished').length)
  })() }, [])

  const toggleFav = (id: string) => patchSettings({ favorites: settings.favorites.includes(id) ? settings.favorites.filter((x) => x !== id) : [...settings.favorites, id] })
  const visible = GAMES.filter((g) => !settings.hiddenGames.includes(g.id))
  const shown = useMemo(() => {
    if (tab === 'all') return visible
    if (tab === 'favorites') return visible.filter((g) => settings.favorites.includes(g.id))
    if (tab === 'recent') return visible.filter((g) => stats.get(g.id)?.lastAt).sort((a, b) => (stats.get(b.id)?.lastAt ?? 0) - (stats.get(a.id)?.lastAt ?? 0))
    if (tab === 'daily') return []
    return visible.filter((g) => g.cats.includes(tab))
  }, [tab, visible, stats, settings.favorites])
  const tabs: { value: Tab; label: string }[] = [{ value: 'all', label: 'All games' }, { value: 'strategy', label: 'Strategy' }, { value: 'logic', label: 'Logic' }, { value: 'memory', label: 'Memory' }, { value: 'number', label: 'Number' }, { value: 'spatial', label: CAT_LABEL.spatial }, { value: 'daily', label: 'Daily challenges' }, { value: 'recent', label: 'Recently played' }, { value: 'favorites', label: 'Favorites' }]
  const lastGame = last ? gameById(last) : undefined

  return (
    <div>
      <PageHeader title="Games" subtitle="Chess is the main event — and a whole academy of logic, memory and number games sits beside it. Everything works offline and saves automatically." />
      <ReminderBanner />
      <div className="hide-scrollbar mb-5 max-w-full overflow-x-auto"><div className="flex w-max items-center gap-1.5" role="group" aria-label="Chess pages"><span className="mr-1 text-[12px] font-medium text-muted">Chess</span>{[['/play', 'Play vs AI'], ['/versus', 'Pass & Play'], ['/puzzles', 'Puzzles'], ['/openings', 'Openings'], ['/learn', 'Lessons'], ['/coach', 'AI Coach'], ['/games', 'History']].map(([to, l]) => <Link key={to} to={to} className="tint t-chess rounded-full px-3.5 py-1.5 text-[13px] font-medium">{l}</Link>)}</div></div>
      {lastGame && (
        <Link to={lastGame.route} className="card mb-6 flex items-center gap-4 p-4 transition hover:-translate-y-0.5">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-surface-2 text-accent"><Undo2 size={19} /></div>
          <div className="min-w-0 flex-1"><div className="text-[13px] text-muted">Return to previous game</div><div className="font-medium">{lastGame.name}</div></div>
          <span className="text-sm text-accent">Open</span>
        </Link>
      )}
      <div className="mb-6 overflow-x-auto pb-1"><Segmented value={tab} onChange={setTab} label="Game categories" options={tabs} /></div>
      {tab === 'daily' ? <DailyChallenges /> : shown.length === 0 ? (
        <Empty title={tab === 'favorites' ? 'No favorites yet' : tab === 'recent' ? 'Nothing played yet' : 'No games here'}>{tab === 'favorites' ? 'Tap the star on a game to pin it here.' : 'Play a game and it will appear here.'}</Empty>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((g) => <GameCard key={g.id} def={g} stats={stats.get(g.id)} fav={settings.favorites.includes(g.id)} resumable={g.id === 'chess' ? chessActive : saves.some((s) => s.gameId === g.id && !s.key.includes(':daily:'))} chessRating={profile?.rating} chessGames={chessDone} onFav={() => toggleFav(g.id)} />)}
        </div>
      )}
      {settings.hiddenGames.length > 0 && <Card className="mt-6 p-4 text-sm text-muted">{settings.hiddenGames.length} game{settings.hiddenGames.length > 1 ? 's are' : ' is'} hidden. Show them again in Settings → Game preferences.</Card>}
    </div>
  )
}
