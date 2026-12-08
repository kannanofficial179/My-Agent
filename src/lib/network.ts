import { create } from 'zustand'

/**
 * Is the internet really there? `navigator.onLine` only says a network is attached (Wi-Fi with no internet still says yes),
 * so this also asks the streaming host for a tiny empty response.
 */
export type NetStatus = 'online' | 'limited' | 'offline'
const PROBE_URL = 'https://www.youtube.com/generate_204'
const SLOW_MS = 2500
const TIMEOUT_MS = 6000
const RETRY_MS = 8000

export const useNetwork = create<{ status: NetStatus; checkedAt: number | null }>(() => ({ status: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online', checkedAt: null }))
const put = (status: NetStatus) => useNetwork.setState({ status, checkedAt: Date.now() })

let running: Promise<NetStatus> | null = null
let retry: ReturnType<typeof setTimeout> | undefined
export function checkNetwork(f: typeof fetch = fetch): Promise<NetStatus> {
  return (running ??= (async () => {
    clearTimeout(retry)
    let status: NetStatus = 'offline'
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), TIMEOUT_MS); const from = Date.now()
      try { await f(PROBE_URL, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal }); status = Date.now() - from > SLOW_MS ? 'limited' : 'online' }
      catch { status = ctl.signal.aborted ? 'limited' : 'offline' }
      finally { clearTimeout(t) }
    }
    put(status)
    // Only keep asking while something is wrong; a healthy connection costs no extra traffic.
    if (status !== 'online') retry = setTimeout(() => void checkNetwork(f), RETRY_MS)
    return status
  })().finally(() => { running = null }))
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => { put('offline'); clearTimeout(retry); retry = setTimeout(() => void checkNetwork(), RETRY_MS) })
  window.addEventListener('online', () => void checkNetwork())
  ;(navigator as { connection?: EventTarget }).connection?.addEventListener?.('change', () => void checkNetwork())
}
