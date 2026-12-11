import { resilientFetch } from '@/lib/resilient'

/** One request helper for every token plugin: the same plain-language errors everywhere. */
export type PluginCode = 'expired' | 'denied' | 'rate' | 'offline' | 'blocked' | 'failed' | 'not-connected'
export class IntegrationError extends Error { constructor(public code: PluginCode, message: string) { super(message) } }

export async function request<T>(name: string, url: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try { res = await resilientFetch(url, { ...init, referrerPolicy: 'no-referrer' }) } catch {
    const off = typeof navigator !== 'undefined' && navigator.onLine === false
    throw new IntegrationError(off ? 'offline' : 'blocked', off ? `You’re offline, so I can’t reach ${name}.` : `I couldn’t reach ${name} right now.`)
  }
  if (res.status === 401) throw new IntegrationError('expired', `${name} rejected the token (expired or wrong). Reconnect it in Settings → Plugins.`)
  if (res.status === 429 || (res.status === 403 && res.headers?.get('x-ratelimit-remaining') === '0')) throw new IntegrationError('rate', `${name} says too many requests. Try again in a little while.`)
  if (res.status === 403) throw new IntegrationError('denied', `${name} refused: the token doesn’t have permission for this.`)
  if (!res.ok) throw new IntegrationError('failed', `${name} answered with an error (${res.status}).`)
  return (await res.json()) as T
}
