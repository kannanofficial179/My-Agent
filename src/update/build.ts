/** Which build is running, and which one the website is publishing right now (`version.json`, written by the build). */

export interface Build {
  version: string
  commit: string
  builtAt: string
  deployment?: string
}

const defined = (v: () => string) => { try { return v() } catch { return '' } }

/** The copy that is running: baked in at build time. */
export const running: Build = {
  version: defined(() => __APP_VERSION__),
  commit: defined(() => __APP_COMMIT__),
  builtAt: defined(() => __APP_BUILT__),
  deployment: defined(() => __APP_DEPLOYMENT__),
}

export const shortSha = (s: string) => s.slice(0, 7)

/** A readable build number made from the build time (UTC), so it only ever goes up. */
export function buildNumber(b: Build): string {
  const t = Date.parse(b.builtAt)
  if (Number.isNaN(t)) return ''
  return new Date(t).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '.')
}

/** Newer means built later. Version strings and commit ids are never compared as text. */
export function isNewer(published: Build, current: Build): boolean {
  const a = Date.parse(published.builtAt); const b = Date.parse(current.builtAt)
  return !Number.isNaN(a) && !Number.isNaN(b) && a > b
}

export class UpdateError extends Error {}

function parseBuild(v: unknown): Build {
  const j = v as Partial<Record<keyof Build, unknown>> | null
  if (!j || typeof j.version !== 'string' || typeof j.builtAt !== 'string' || Number.isNaN(Date.parse(j.builtAt))) throw new UpdateError('The published version information isn’t valid.')
  return { version: j.version, builtAt: j.builtAt, commit: typeof j.commit === 'string' ? j.commit : '', deployment: typeof j.deployment === 'string' ? j.deployment : '' }
}

/** Settles with the promise, or fails after `ms`, so nothing can wait forever. */
export function within<T>(p: Promise<T>, ms: number, message: string, onTimeout?: () => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { onTimeout?.(); reject(new UpdateError(message)) }, ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e: unknown) => { clearTimeout(t); reject(e) })
  })
}

/** Reads the build the website is serving right now, never a cached copy. */
export async function fetchPublished(opts: { fetch?: typeof fetch; base?: string; timeoutMs?: number; now?: number } = {}): Promise<Build> {
  const { base = import.meta.env.BASE_URL, timeoutMs = 10_000, now = Date.now() } = opts
  const f = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  const abort = new AbortController()
  const read = async () => {
    let res: Response
    try { res = await f(`${base}version.json?t=${now}`, { cache: 'no-store', credentials: 'same-origin', signal: abort.signal }) }
    catch { throw new UpdateError('Couldn’t reach the website. Check your connection and try again.') }
    if (res.status === 404) throw new UpdateError('The website isn’t publishing version information yet. It may still be deploying.')
    if (!res.ok) throw new UpdateError(`The website answered with an error (${res.status}).`)
    let json: unknown
    try { json = await res.json() } catch { throw new UpdateError('The published version information isn’t valid.') }
    return parseBuild(json)
  }
  return within(read(), timeoutMs, 'The check took too long. Try again.', () => abort.abort())
}
