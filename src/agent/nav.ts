/** Navigation service. The app registers the real React Router `navigate`; the agent uses it — it never fakes navigation. */
type Navigate = (to: string, opts?: { replace?: boolean }) => void
let navigateFn: Navigate | null = null

export const setNavigator = (fn: Navigate | null) => { navigateFn = fn }
export function currentPath(): string {
  const h = typeof window !== 'undefined' ? window.location.hash : ''
  return h.startsWith('#') ? h.slice(1).split('?')[0] || '/' : '/'
}
export function currentLocation(): string { const h = typeof window !== 'undefined' ? window.location.hash : ''; return h.startsWith('#') ? h.slice(1) || '/' : '/' }

/** Navigate and confirm the location actually changed. Resolves false if no navigator is mounted or the route did not change. */
export async function go(path: string, timeoutMs = 2500): Promise<boolean> {
  if (!navigateFn) return false
  const target = path.split('?')[0]
  navigateFn(path)
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) { if (currentPath() === target) return true; await new Promise((r) => setTimeout(r, 40)) }
  return currentPath() === target
}
