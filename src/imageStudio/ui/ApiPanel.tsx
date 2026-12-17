import { useEffect } from 'react'
import { Badge, Button, Card, Segmented } from '@/components/ui'
import { askConfirm } from '@/components/Dialogs'
import { Toggle, Select, fieldClass } from '@/settings/kit'
import { useAuth } from '@/lib/auth'
import { clearCreations, clearHistory, listCreations, type Retention } from '../gallery'
import { useStudio, type Mode } from '../store'
import { QuotaCard } from './bits'

const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: 'free', label: 'Hobbay Free', hint: 'Uses your free images for today.' },
  { value: 'personal', label: 'Personal API', hint: 'Uses your own provider account. Never touches the free images.' },
  { value: 'auto', label: 'Automatic', hint: 'Free while images remain, then asks before using your own API.' },
]

/** API access, usage and storage. Settings → Image generation. */
export function ApiPanel() {
  const s = useStudio(); const uid = useAuth((a) => a.user?.uid ?? 'local'); const { prefs, catalog, connection } = s
  useEffect(() => { void s.loadCatalog(); void s.refreshQuota() }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const provider = catalog?.providers.find((p) => p.id === prefs.provider)
  const models = catalog?.models.filter((m) => m.provider === prefs.provider) ?? []
  const model = models.find((m) => m.id === prefs.personalModel) ?? models[0]
  const setup = catalog && (!catalog.shared.providerConfigured ? 'The shared service key isn’t set up on this server yet, so the free plan is unavailable. You can still use your own key.' : catalog.shared.quotaStore === 'missing' ? 'The free plan needs a server database (FIREBASE_SERVICE_ACCOUNT) that isn’t set up yet, so it is paused. Your own key still works.' : catalog.shared.quotaStore === 'memory-dev' ? 'Development mode: the allowance is kept in memory and resets when the server restarts.' : undefined)
  const complete = prefs.provider === 'cloudflare' ? !!prefs.accountId.trim() && s.token.trim().length > 7 : s.token.trim().length > 7
  return (
    <div className="space-y-4">
      <QuotaCard quota={s.quota} error={s.quotaError} limit={catalog?.limit ?? 10} setup={setup || undefined} />
      <Card>
        <h2 className="text-[17px] font-semibold">How images are made</h2>
        <div className="mt-3"><Segmented value={prefs.mode} onChange={(mode) => s.setPrefs({ mode })} label="Image access" options={MODES.map((m) => ({ value: m.value, label: m.label }))} /></div>
        <p className="mt-2 text-[12.5px] text-muted">{MODES.find((m) => m.value === prefs.mode)!.hint} Hobbay never switches to a service that could charge you without asking first.</p>
      </Card>
      <Card>
        <div className="flex items-center justify-between gap-2"><h2 className="text-[17px] font-semibold">Personal API</h2>
          <Badge tone={connection.status === 'connected' ? 'good' : connection.status === 'error' ? 'bad' : 'muted'}>{connection.status === 'connected' ? `Connected · ${connection.account}` : connection.status === 'testing' ? 'Testing…' : connection.status === 'error' ? 'Not connected' : 'Not connected'}</Badge></div>
        <label className="mt-3 block text-[13px] font-medium">Provider
          <select value={prefs.provider} onChange={(e) => { s.setPrefs({ provider: e.target.value, personalModel: catalog?.models.find((m) => m.provider === e.target.value)?.id ?? prefs.personalModel }); s.disconnect() }} className={`${fieldClass} mt-1`}>{(catalog?.providers ?? []).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
        {provider?.fields.map((f) => (
          <label key={f.id} className="mt-3 block text-[13px] font-medium">{f.label}
            <input type={f.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} autoCapitalize="off" value={f.id === 'token' ? s.token : prefs.accountId} onChange={(e) => (f.id === 'token' ? s.setToken(e.target.value) : (s.setPrefs({ accountId: e.target.value }), s.disconnect()))} className={`${fieldClass} mt-1`} />
          </label>
        ))}
        <p className="mt-2 text-[12px] text-muted">{provider?.help}</p>
        <p className="mt-2 rounded-xl bg-surface-2 p-3 text-[12px] text-muted">Your key is kept only in this tab’s memory while the app is open. It is not saved on this device or on Hobbay’s servers, so you will enter it again after reloading. When you generate, it is sent over HTTPS to Hobbay’s function, used once for your request and not stored or logged.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" disabled={!complete || connection.status === 'testing'} onClick={() => void s.connect()}>{connection.status === 'connected' ? 'Test again' : 'Test & connect'}</Button>
          {(s.token || connection.status === 'connected') && <Button variant="ghost" onClick={() => s.disconnect()}>Disconnect</Button>}
        </div>
        {connection.status === 'error' && <p role="alert" className="mt-2 text-[13px] text-bad">{connection.message}</p>}
        {models.length > 0 && <>
          <label className="mt-4 block text-[13px] font-medium">Model
            <select value={model?.id} onChange={(e) => s.setPrefs({ personalModel: e.target.value })} className={`${fieldClass} mt-1`}>{models.map((m) => <option key={m.id} value={m.id}>{m.label}{m.paid ? ' · may be billed' : ''}</option>)}</select></label>
          {model && <p className="mt-1 text-[12px] text-muted">{model.note}{!model.verified ? ' This integration has not been tested against a live account yet.' : ''}</p>}
        </>}
        <p className="mt-3 text-[12px] text-muted">Provider usage and billing are shown in your provider’s own dashboard; Hobbay can’t read them.</p>
      </Card>
      <Card>
        <h2 className="text-[17px] font-semibold">Storage & privacy</h2>
        <div className="mt-2 divide-y divide-line">
          <Toggle label="Save new pictures to My Creations" desc="Pictures stay on this device only." checked={prefs.autosave} onChange={(autosave) => s.setPrefs({ autosave })} />
          <Select<Retention> label="Keep pictures" value={prefs.retention} onChange={(retention) => s.setPrefs({ retention })} options={[{ value: 'keep', label: 'Until I delete them' }, { value: '30', label: 'For 30 days' }, { value: '7', label: 'For 7 days' }]} />
        </div>
        <p className="mt-2 text-[12px] text-muted">Only your prompt, the chosen style and size go to the image provider. Your name, email and other data are not sent. Pictures are not uploaded anywhere by Hobbay.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="danger" onClick={async () => { const n = (await listCreations(uid)).length; if (await askConfirm('Delete all your creations?', { body: n ? `${n} picture${n === 1 ? '' : 's'} will be deleted from this device.` : 'There are none saved.', yes: 'Delete', danger: true })) await clearCreations(uid) }}>Delete all creations</Button>
          <Button variant="ghost" onClick={async () => { if (await askConfirm('Clear generation history?', { yes: 'Clear', danger: true })) await clearHistory(uid) }}>Clear history</Button>
        </div>
      </Card>
    </div>
  )
}
