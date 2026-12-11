/** Remembers the errors the app really hit on this device, so an audit can report them. Messages only, never data. */
export interface Seen { message: string; where: string; screen: string; count: number; at: number }
const KEY = 'gm-app-errors'
export const seenErrors = (): Seen[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Seen[] } catch { return [] } }
export const clearErrors = () => { try { localStorage.removeItem(KEY) } catch { /* storage unavailable */ } }

const scrub = (s: string) => s.replace(/https?:\/\/\S+/g, (u) => u.split(/[?#]/)[0]).replace(/[\w.+-]+@[\w-]+\.\w+/g, '[email]').replace(/[A-Za-z0-9_-]{24,}/g, '[…]').slice(0, 200)
/** Not faults in the app: a dropped connection, or the browser declining to autoplay. */
const NOISE = /failed to fetch|networkerror|load failed|aborterror|notallowederror|resizeobserver loop|network disabled/i

export function noteError(message: string, where = '') {
  if (!message || NOISE.test(message)) return
  try {
    const m = scrub(message); const all = seenErrors(); const had = all.find((e) => e.message === m)
    const screen = location.hash.slice(1).split('?')[0] || '/'
    const next: Seen = { message: m, where: scrub(where), screen, count: (had?.count ?? 0) + 1, at: Date.now() }
    localStorage.setItem(KEY, JSON.stringify([next, ...all.filter((e) => e !== had)].slice(0, 20)))
  } catch { /* recording must never cause another error */ }
}

export function watchErrors(target: Window = window) {
  target.addEventListener('error', (e) => noteError(e.message, e.filename ? `${e.filename.split('/').pop()}:${e.lineno}` : ''))
  target.addEventListener('unhandledrejection', (e) => { const r = e.reason as { name?: string; message?: string } | undefined; noteError(r?.message ? `${r.name ?? 'Error'}: ${r.message}` : String(e.reason), 'unhandled promise') })
}
