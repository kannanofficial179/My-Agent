/**
 * `fetch` for reading things: a passing failure (dropped connection, 5xx, "slow down") is tried again with growing,
 * jittered pauses; a refusal that won't change (bad key, not found) is returned at once. Identical requests in flight
 * share one call. Anything that writes is sent exactly once, never retried.
 */
export interface Retry { tries?: number; baseMs?: number; /** Never wait longer than this; a longer Retry-After ends the attempt. */ maxMs?: number }
export const RETRY: Required<Retry> = { tries: 3, baseMs: 600, maxMs: 8000 }
const PASSING = new Set([408, 425, 429, 500, 502, 503, 504])
const inFlight = new Map<string, Promise<Response>>()

const aborted = () => new DOMException('The request was cancelled.', 'AbortError')
const pause = (ms: number, signal?: AbortSignal | null) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(aborted())
  const t = setTimeout(done, ms)
  function stop() { clearTimeout(t); reject(aborted()) }
  function done() { signal?.removeEventListener('abort', stop); resolve() }
  signal?.addEventListener('abort', stop, { once: true })
})

/** Seconds or a date, as the server sent it. */
function askedToWait(res: Response): number | undefined {
  const v = res.headers?.get('retry-after'); if (!v) return undefined
  const s = Number(v); const ms = Number.isFinite(s) ? s * 1000 : Date.parse(v) - Date.now()
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined
}

async function attempt(url: string, init: RequestInit, o: Required<Retry>): Promise<Response> {
  for (let i = 1; ; i++) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    let res: Response | undefined; let failure: unknown
    try { res = await fetch(url, init) } catch (e) { failure = e }
    const passing = res ? PASSING.has(res.status) : !offline && !init.signal?.aborted && (failure as { name?: string })?.name !== 'AbortError'
    const wait = res && passing ? askedToWait(res) : undefined
    if (!passing || i >= o.tries || (wait ?? 0) > o.maxMs) { if (res) return res; throw failure }
    await pause(wait ?? Math.min(o.maxMs, o.baseMs * 2 ** (i - 1)) * (0.5 + Math.random() / 2), init.signal)
  }
}

export function resilientFetch(url: string, init: RequestInit = {}, retry: Retry = {}): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase()
  if (method !== 'GET' && method !== 'HEAD') return fetch(url, init)
  const o = { ...RETRY, ...retry }
  // a request someone can cancel is theirs alone
  if (init.signal) return attempt(url, init, o)
  const key = `${method} ${url} ${JSON.stringify(init.headers ?? {})}`
  let job = inFlight.get(key)
  if (!job) { job = attempt(url, init, o).finally(() => inFlight.delete(key)); inFlight.set(key, job) }
  return job.then((r) => (typeof r.clone === 'function' ? r.clone() : r))
}
