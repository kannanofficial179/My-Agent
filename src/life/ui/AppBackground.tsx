import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { imageCss, layerStyle, showsOn, useBackground } from '../background'

/** Draws the optional personal background behind the app. Renders nothing until one is chosen. */
export function AppBackground() {
  const prefs = useBackground((s) => s.prefs); const url = useBackground((s) => s.customUrl)
  useEffect(() => { if (prefs.source === 'custom' && !url) void useBackground.getState().loadCustom().catch(() => undefined) }, [prefs.source, url])
  const { pathname } = useLocation()
  const st = layerStyle(prefs, imageCss(prefs, url))
  if (!st || !showsOn(prefs, pathname)) return null
  return <div aria-hidden data-testid="app-background" className="pointer-events-none fixed inset-0 z-0 overflow-hidden"><div className="absolute inset-0" style={st.image} /><div className="absolute inset-0" style={st.veil} /></div>
}
