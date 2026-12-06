import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { gameById } from '@/games/registry'
import { useApp } from '@/store/app'

/** Opens the user's chosen "default game on launch" once per browser session, only when the app opens on the dashboard. */
export function LaunchGame() {
  const nav = useNavigate(); const loc = useLocation()
  const defaultGame = useApp((s) => s.settings.defaultGame)
  const hidden = useApp((s) => s.settings.hiddenGames)
  useEffect(() => {
    let launched = false
    try { launched = sessionStorage.getItem('gm-launched') === '1'; sessionStorage.setItem('gm-launched', '1') } catch { /* ignore */ }
    if (launched || loc.pathname !== '/' || defaultGame === 'dashboard' || hidden.includes(defaultGame)) return
    const g = gameById(defaultGame)
    if (g) nav(g.route, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}
