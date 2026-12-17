import { create } from 'zustand'
import { getCatalog, getQuota, testPersonal, StudioError, type Catalog, type Quota } from './api'
import type { Retention } from './gallery'

export type Mode = 'free' | 'personal' | 'auto'
export interface Prefs { mode: Mode; provider: string; accountId: string; personalModel: string; retention: Retention; autosave: boolean }
export type Connection = { status: 'none' } | { status: 'testing' } | { status: 'connected'; account: string; at: number } | { status: 'error'; message: string }
const KEY = 'hobbay-image-prefs'
const DEFAULTS: Prefs = { mode: 'free', provider: 'cloudflare', accountId: '', personalModel: 'cf-flux-schnell', retention: 'keep', autosave: true }
const load = (): Prefs => { try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) } } catch { return { ...DEFAULTS } } }

interface State {
  prefs: Prefs
  /** The key lives only in this tab's memory. It is never written to localStorage, IndexedDB or the server's storage; reload and it is gone. */
  token: string
  connection: Connection
  catalog: Catalog | null; catalogError: string
  quota: Quota | null; quotaError: string
  setPrefs: (p: Partial<Prefs>) => void
  setToken: (t: string) => void
  loadCatalog: () => Promise<void>
  refreshQuota: () => Promise<void>
  connect: () => Promise<boolean>
  disconnect: () => void
}
export const useStudio = create<State>((set, get) => ({
  prefs: load(), token: '', connection: { status: 'none' }, catalog: null, catalogError: '', quota: null, quotaError: '',
  setPrefs(p) { const prefs = { ...get().prefs, ...p }; try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* storage unavailable */ } set({ prefs }) },
  setToken(token) { set({ token, ...(get().connection.status === 'connected' ? { connection: { status: 'none' as const } } : {}) }) },
  async loadCatalog() { try { set({ catalog: await getCatalog(), catalogError: '' }) } catch (e) { set({ catalogError: e instanceof StudioError ? e.message : 'The image service could not be reached.' }) } },
  async refreshQuota() { try { set({ quota: await getQuota(), quotaError: '' }) } catch (e) { set({ quota: null, quotaError: e instanceof StudioError ? e.message : 'Could not read your free allowance.' }) } },
  /** Only a real, successful test marks the key as connected. */
  async connect() {
    const { prefs, token } = get(); set({ connection: { status: 'testing' } })
    try { const r = await testPersonal({ provider: prefs.provider, accountId: prefs.accountId.trim(), token: token.trim() }); set({ connection: { status: 'connected', account: r.account, at: Date.now() } }); return true }
    catch (e) { set({ connection: { status: 'error', message: e instanceof StudioError ? e.message : 'The connection test failed.' } }); return false }
  },
  disconnect() { set({ token: '', connection: { status: 'none' } }) },
}))
