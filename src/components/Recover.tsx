/**
 * Catches a screen that fails to draw, so one error no longer blanks the app. A file missing after a new release is
 * cured by reloading, which is done once; if it happens again straight away, you are asked instead of looping.
 * Nothing stored is touched.
 */
import { Component, type ReactNode } from 'react'
import { noteError } from '@/audit/errors'

const STALE = /dynamically imported module|importing a module script failed|loading (css )?chunk|preload css/i
const KEY = 'gm-recovered-at'
const COOLDOWN = 60_000

/** True when a reload is worth trying now: not tried in the last minute, and there is a network to fetch from. */
export function shouldReload(error: Error, now = Date.now()): boolean {
  if (!STALE.test(error.message) || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false
  try { if (now - Number(sessionStorage.getItem(KEY) ?? 0) < COOLDOWN) return false; sessionStorage.setItem(KEY, String(now)) } catch { return false }
  return true
}

interface Props { children: ReactNode; /** A change (the address, say) gives the screen another chance. */ reset?: string; reload?: () => void }
export class Recover extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error) {
    noteError(`${error.name}: ${error.message}`, 'screen failed to draw')
    if (shouldReload(error)) (this.props.reload ?? (() => location.reload()))()
  }
  componentDidUpdate(before: Props) { if (this.state.error && before.reset !== this.props.reset) this.setState({ error: null }) }
  render() {
    if (!this.state.error) return this.props.children
    const stale = STALE.test(this.state.error.message)
    return (
      <div role="alert" className="card mx-auto my-10 max-w-sm p-5 text-center">
        <p className="text-[15px] font-semibold">{stale ? 'A new version is ready' : 'This screen hit a problem'}</p>
        <p className="mt-1.5 text-[13px] text-muted">{stale ? 'Reload to get the files it needs.' : 'The rest of the app still works, and your data hasn’t been touched.'}</p>
        <div className="mt-4 flex justify-center gap-2">
          <button type="button" onClick={() => this.setState({ error: null })} className="h-9 rounded-full bg-surface-2 px-4 text-[13px] font-medium">Try again</button>
          <button type="button" onClick={() => { if (stale) location.reload(); else { location.hash = '#/'; this.setState({ error: null }) } }} className="h-9 rounded-full bg-ink px-4 text-[13px] font-medium text-bg">{stale ? 'Reload' : 'Go home'}</button>
        </div>
      </div>
    )
  }
}
