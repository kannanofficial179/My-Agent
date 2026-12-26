import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import './index.css'
import App from './App'
import { applyCachedTheme } from './store/app'
import { countApiCalls } from './lib/apiUsage'
import { watchErrors } from './audit/errors'
import { Recover } from './components/Recover'

if (import.meta.env.MODE === 'emulator') await import('./lib/emulators')
watchErrors()
applyCachedTheme()
countApiCalls()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <Recover><App /></Recover>
    </HashRouter>
  </StrictMode>,
)

// Dismiss the splash once the first frame is painted, but keep it up long enough to see the intro animation.
const splash = document.getElementById('splash')
if (splash) {
  const minMs = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1300
  const t0 = performance.now()
  requestAnimationFrame(() => setTimeout(() => {
    splash.classList.add('hide')
    setTimeout(() => splash.remove(), 600)
  }, Math.max(0, minMs - (performance.now() - t0))))
}
