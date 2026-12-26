import { Suspense, useEffect } from 'react'
import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import { GAME_COMPONENTS } from '@/games/components'
import { gameById } from '@/games/registry'
import { PageLoader } from '@/components/ui'
import { useApp } from '@/store/app'

/** One route for every game. Keyed by id so switching games fully remounts (and so autosaves) the previous one. */
export default function GameRoute() {
  const { id = '' } = useParams()
  const [sp] = useSearchParams()
  const hidden = useApp((s) => s.settings.hiddenGames)
  const def = gameById(id)
  const Comp = GAME_COMPONENTS[id]
  useEffect(() => { if (def) try { localStorage.setItem('gm-last-game', def.id) } catch { /* ignore */ } }, [def])
  if (!def || !Comp) return <Navigate to="/hub" replace />
  if (hidden.includes(id)) return <Navigate to="/hub" replace />
  return <Suspense fallback={<PageLoader label="Loading game…" />}><Comp key={`${id}:${sp.get('daily') ?? ''}`} daily={sp.get('daily') === '1'} /></Suspense>
}
