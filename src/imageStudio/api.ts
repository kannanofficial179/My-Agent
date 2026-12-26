/** Talks to /api/image (the only place that holds provider keys and the shared allowance). Nothing here stores a key. */
import { firebaseConfigured, getFirebaseApp } from '@/lib/firebase'

export interface ModelInfo { id: string; provider: string; label: string; note: string; ratios: string[]; sizes: ('standard' | 'hd')[]; negative: boolean; paid: boolean; shared: boolean; maxImages: number; verified: boolean }
export interface ProviderInfo { id: string; label: string; fields: { id: string; label: string; secret?: boolean }[]; help: string }
export interface StyleInfo { id: string; label: string; hint: string }
export interface Catalog { models: ModelInfo[]; providers: ProviderInfo[]; styles: StyleInfo[]; ratios: string[]; limit: number; shared: { providerConfigured: boolean; quotaStore: 'firestore' | 'memory-dev' | 'missing' } }
export interface Quota { limit: number; used: number; reserved: number; remaining: number; date: string; resetAt: number }
export interface Personal { provider: string; accountId?: string; token: string }
export interface GenerateBody { mode: 'free' | 'personal'; modelId: string; prompt: string; negative?: string; style?: string; ratio: string; size: string; count: number; key: string; personal?: Personal }
export interface GenerateReply { images: { mime: string; base64: string }[]; requested: number; generated: number; charged: number; quota?: Quota; width: number; height: number; model: string; error: { code: string; message: string } | null }

export class StudioError extends Error {
  constructor(public code: string, message: string, public status = 0, public extra: { quota?: Quota; charged?: number } = {}) { super(message) }
}
const url = (q = '') => `${import.meta.env.BASE_URL}api/image${q}`

async function idToken(force = false): Promise<string | null> {
  if (!firebaseConfigured) return null
  try { const { getAuth } = await import('firebase/auth'); return (await getAuth(getFirebaseApp()).currentUser?.getIdToken(force)) ?? null } catch { return null }
}
async function send<T>(q: string, init: RequestInit = {}, auth = true): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (auth) { const t = await idToken(attempt > 0); if (t) headers.authorization = `Bearer ${t}` }
    let res: Response
    try { res = await fetch(url(q), { ...init, headers }) } catch (e) { if ((e as { name?: string })?.name === 'AbortError') throw new StudioError('cancelled', 'Cancelled.'); throw new StudioError('network', navigator.onLine === false ? 'You’re offline.' : 'Could not reach Hobbay’s image service. Check your connection.') }
    const j = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (res.status === 401 && j.error === 'sign-in-required' && auth && attempt === 0) continue   // the sign-in may just have expired: one fresh token
    if (!res.ok) throw new StudioError(String(j.error ?? 'failed'), String(j.message ?? 'Something went wrong.'), res.status, { quota: j.quota as Quota | undefined, charged: j.charged as number | undefined })
    return j as T
  }
}
/** An answer without its lists comes from something other than the image service, for example a plain web page. */
export const getCatalog = async () => { const c = await send<Catalog>('?action=catalog', {}, false); if (!Array.isArray(c.providers) || !Array.isArray(c.models) || !c.shared) throw new StudioError('network', 'Could not reach Hobbay’s image service.'); return c }
export const getQuota = () => send<Quota>('?action=quota')
export const testPersonal = (personal: Personal) => send<{ ok: true; account: string }>('', { method: 'POST', body: JSON.stringify({ action: 'test', personal }) })
export const generateImages = (b: GenerateBody, signal?: AbortSignal) => send<GenerateReply>('', { method: 'POST', body: JSON.stringify({ action: 'generate', ...b }), signal })
