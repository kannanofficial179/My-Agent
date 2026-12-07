/** Connect, verify, run and disconnect. "Connected" is only ever recorded after the provider accepted a real request. */
import { pluginById, type Item } from './catalog'
import { IntegrationError } from './http'
import { clearVault, getSecret, removeSecret, setSecret } from './vault'
import { isConnected as zohoConnected, loadZoho } from '../zoho'
import { googleConnected, loadGoogle } from '../google'
import { loadSimple } from '../keyless'

export interface PluginState { account?: string; connectedAt?: number; lastOk?: number; error?: string }
export interface Activity { at: number; plugin: string; what: string; ok: boolean; detail?: string }
export type Status = 'connected' | 'off' | 'setup' | 'error' | 'ready' | 'planned'

const S = 'hobbay-plugins-state'; const A = 'hobbay-plugins-activity'
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T | null) ?? d } catch { return d } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* storage unavailable */ } }
const states = () => read<Record<string, PluginState>>(S, {})
export const stateOf = (id: string): PluginState => states()[id] ?? {}
const patch = (id: string, p: PluginState | null) => { const all = states(); if (p) all[id] = { ...all[id], ...p }; else delete all[id]; write(S, all) }
export const activity = () => read<Activity[]>(A, [])
const record = (plugin: string, what: string, ok: boolean, detail?: string) => write(A, [{ at: Date.now(), plugin, what, ok, detail }, ...activity()].slice(0, 40))

export function status(id: string): Status {
  const p = pluginById(id); if (!p || p.kind === 'planned') return 'planned'
  if (p.kind === 'open') return 'ready'
  if (p.kind === 'builtin') {
    if (id === 'zoho') { const c = loadZoho(); return !c.enabled ? 'off' : zohoConnected(c) ? 'connected' : c.token ? 'error' : 'setup' }
    if (id === 'google') { const c = loadGoogle(); return !c.enabled ? 'off' : googleConnected(c) ? 'connected' : c.token ? 'error' : 'setup' }
    return loadSimple(id as 'weather' | 'currency').enabled ? 'ready' : 'off'
  }
  const s = stateOf(id); return s.error ? 'error' : s.connectedAt ? 'connected' : 'setup'
}
const message = (e: unknown) => (e instanceof IntegrationError ? e.message : 'Something unexpected came back from the service.')

export async function connect(id: string, creds: Record<string, string>): Promise<{ ok: true; account: string } | { ok: false; error: string }> {
  const p = pluginById(id); if (!p?.test) return { ok: false, error: 'This plugin can’t be connected.' }
  const clean = Object.fromEntries((p.fields ?? []).map((f) => [f.id, (creds[f.id] ?? '').trim()]))
  if (Object.values(clean).some((v) => !v)) return { ok: false, error: 'Fill in every field first.' }
  try {
    const account = await p.test(clean)
    await setSecret(id, clean); patch(id, { account, connectedAt: Date.now(), lastOk: Date.now(), error: undefined }); record(id, 'Connected', true)
    return { ok: true, account }
  } catch (e) { record(id, 'Connect failed', false, message(e)); return { ok: false, error: message(e) } }
}
export async function testConnection(id: string) {
  const p = pluginById(id); const c = await getSecret(id)
  if (!p?.test || !c) return { ok: false as const, error: 'Not connected yet.' }
  try { const account = await p.test(c); patch(id, { account, lastOk: Date.now(), error: undefined }); record(id, 'Connection test', true); return { ok: true as const, account } }
  catch (e) { patch(id, { error: message(e) }); record(id, 'Connection test', false, message(e)); return { ok: false as const, error: message(e) } }
}
export async function disconnect(id: string) { await removeSecret(id); patch(id, null); record(id, 'Disconnected (token deleted from this device)', true) }
export async function forgetAll() { await clearVault(); try { localStorage.removeItem(S); localStorage.removeItem(A) } catch { /* */ } }

export async function runOp(pluginId: string, opId: string, input = ''): Promise<Item[]> {
  const p = pluginById(pluginId); const op = p?.ops?.find((o) => o.id === opId)
  if (!p || !op) throw new IntegrationError('failed', 'That plugin action doesn’t exist.')
  const creds = p.kind === 'token' ? await getSecret(pluginId) : {}
  if (!creds) throw new IntegrationError('not-connected', `${p.name} isn’t connected yet. Open Settings → Plugins → ${p.name}.`)
  try { const items = await op.run(creds, input); if (p.kind === 'token') patch(pluginId, { lastOk: Date.now(), error: undefined }); record(pluginId, op.label, true); return items }
  catch (e) {
    if (e instanceof IntegrationError && e.code === 'expired') patch(pluginId, { error: e.message })
    record(pluginId, op.label, false, message(e)); throw e instanceof IntegrationError ? e : new IntegrationError('failed', message(e))
  }
}
