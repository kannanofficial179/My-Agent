import { useEffect, useState, type ReactNode } from 'react'
import { Mail, Plug, Copy, Check, CloudSun, Coins, CalendarDays } from 'lucide-react'
import { Badge, Button, Card } from '@/components/ui'
import { DCS, connect, disconnect, fetchUnread, isConnected, loadZoho, patchZoho, redirectUri, ZohoError, type ZohoConfig, type ZohoDc } from '@/plugins/zoho'
import { googleConnect, googleConnected, googleDisconnect, googleRedirect, loadGoogle, patchGoogle, fetchGmailUnread, GoogleError, type GoogleConfig } from '@/plugins/google'
import { fetchWeather, loadSimple, patchSimple, PluginError } from '@/plugins/keyless'

const field = 'mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[14px]'
function Shell({ icon, name, desc, enabled, onToggle, children }: { icon: ReactNode; name: string; desc: string; enabled: boolean; onToggle: (v: boolean) => void; children?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-surface-2 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">{icon}</span>
          <div className="min-w-0"><div className="text-[15px] font-semibold">{name}</div><div className="text-[12.5px] text-muted">{desc}</div></div></div>
        <label className="relative inline-flex shrink-0 cursor-pointer items-center"><input type="checkbox" role="switch" aria-label={`${name} plugin`} checked={enabled} onChange={(e) => onToggle(e.target.checked)} className="peer sr-only" />
          <span className="h-6 w-11 rounded-full bg-line transition peer-checked:bg-accent after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" /></label>
      </div>
      {enabled && children && <div className="mt-3 space-y-3 text-[13px]">{children}</div>}
    </div>
  )
}
const Copyable = ({ text }: { text: string }) => {
  const [done, setDone] = useState(false)
  return <div className="mt-2 flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded-lg bg-surface-2 px-2 py-1.5 text-[12px] text-ink">{text}</code>
    <button aria-label="Copy redirect address" onClick={() => { void navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500) }} className="grid h-8 w-8 place-items-center rounded-lg bg-surface-2">{done ? <Check size={14} /> : <Copy size={14} />}</button></div>
}
const useStorageSync = (refresh: () => void) => useEffect(() => { window.addEventListener('storage', refresh); window.addEventListener('focus', refresh); return () => { window.removeEventListener('storage', refresh); window.removeEventListener('focus', refresh) } }, [refresh])

function ZohoRow() {
  const [c, setC] = useState<ZohoConfig>(loadZoho()); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const refresh = () => setC(loadZoho()); useStorageSync(refresh)
  const patch = (p: Partial<ZohoConfig>) => setC(patchZoho(p)); const connected = isConnected(c)
  const test = async () => { setBusy(true); setMsg(''); try { const r = await fetchUnread(3); setMsg(r.items.length ? `Connected${r.email ? ` as ${r.email}` : ''}. Latest unread: ${r.items.map((m) => m.subject).join(' · ')}` : `Connected${r.email ? ` as ${r.email}` : ''}. No unread mail.`); refresh() } catch (e) { setMsg(e instanceof ZohoError ? e.message : 'Could not reach Zoho Mail.') } setBusy(false) }
  return (
    <Shell icon={<Mail size={18} />} name="Zoho Mail" desc="Ask “any new mails?” — read-only." enabled={c.enabled} onToggle={(v) => patch({ enabled: v })}>
      <Badge>{connected ? `Connected${c.email ? ` · ${c.email}` : ''}` : c.token ? 'Sign-in expired' : 'Not connected'}</Badge>
      <label className="block font-medium">Zoho data centre<select value={c.dc} onChange={(e) => patch({ dc: e.target.value as ZohoDc })} className={field}>{DCS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
      <label className="block font-medium">Client ID<input value={c.clientId} onChange={(e) => patch({ clientId: e.target.value.trim() })} placeholder="1000.XXXXXXXXXXXXXXXX" autoCapitalize="off" spellCheck={false} className={field} /></label>
      <div className="rounded-xl bg-bg p-3 text-[12.5px] text-muted"><b className="text-ink">One-time setup</b>
        <ol className="mt-1 list-decimal space-y-0.5 pl-4"><li>Zoho API Console (api-console.zoho.{c.dc}) → <b>Add Client</b> → <b>Client-based Applications</b>.</li><li>Set the <b>Authorized Redirect URI</b> to the address below.</li><li>Paste the Client ID, tap Connect and allow read access.</li></ol><Copyable text={redirectUri()} /></div>
      <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={() => { const r = connect(); setMsg(r.ok ? 'Finish signing in on the Zoho window, then come back.' : r.error) }}>{connected ? 'Reconnect' : 'Connect'}</Button>
        {connected && <Button onClick={() => void test()} disabled={busy}>{busy ? 'Checking…' : 'Check new mail'}</Button>}{c.token && <Button variant="ghost" onClick={() => { disconnect(); refresh(); setMsg('Disconnected.') }}>Disconnect</Button>}</div>
      {msg && <p role="status">{msg}</p>}
      <p className="text-[11.5px] text-muted">Read-only. Zoho sign-ins from this method last about an hour — tap Reconnect when it expires. The token stays on this device.</p>
    </Shell>
  )
}

function GoogleRow() {
  const [c, setC] = useState<GoogleConfig>(loadGoogle()); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const refresh = () => setC(loadGoogle()); useStorageSync(refresh)
  const patch = (p: Partial<GoogleConfig>) => setC(patchGoogle(p)); const connected = googleConnected(c)
  const test = async () => { setBusy(true); setMsg(''); try { const r = await fetchGmailUnread(3); setMsg(r.length ? `Connected. Latest unread: ${r.map((m) => m.subject).join(' · ')}` : 'Connected. No unread Gmail.') } catch (e) { setMsg(e instanceof GoogleError ? e.message : 'Could not reach Google.') } setBusy(false) }
  return (
    <Shell icon={<CalendarDays size={18} />} name="Google (Gmail + Calendar)" desc="“Any new Gmail?”, “google calendar today” — read-only." enabled={c.enabled} onToggle={(v) => patch({ enabled: v })}>
      <Badge>{connected ? 'Connected' : c.token ? 'Sign-in expired' : 'Not connected'}</Badge>
      <label className="block font-medium">Client ID<input value={c.clientId} onChange={(e) => patch({ clientId: e.target.value.trim() })} placeholder="123456-abc.apps.googleusercontent.com" autoCapitalize="off" spellCheck={false} className={field} /></label>
      <div className="rounded-xl bg-bg p-3 text-[12.5px] text-muted"><b className="text-ink">One-time setup</b>
        <ol className="mt-1 list-decimal space-y-0.5 pl-4"><li>Google Cloud Console → enable the <b>Gmail API</b> and <b>Google Calendar API</b>.</li><li>Create an <b>OAuth client ID</b> (type <b>Web application</b>) and add the address below as an <b>Authorized redirect URI</b>.</li><li>Paste the Client ID, tap Connect and allow read-only access.</li></ol><Copyable text={googleRedirect()} /></div>
      <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={() => { const r = googleConnect(); setMsg(r.ok ? 'Finish signing in on the Google window, then come back.' : r.error) }}>{connected ? 'Reconnect' : 'Connect'}</Button>
        {connected && <Button onClick={() => void test()} disabled={busy}>{busy ? 'Checking…' : 'Check Gmail'}</Button>}{c.token && <Button variant="ghost" onClick={() => { googleDisconnect(); refresh(); setMsg('Disconnected.') }}>Disconnect</Button>}</div>
      {msg && <p role="status">{msg}</p>}
      <p className="text-[11.5px] text-muted">Read-only. Google sign-ins from this method last about an hour. The token stays on this device.</p>
    </Shell>
  )
}

function WeatherRow() {
  const [c, setC] = useState(loadSimple('weather')); const [msg, setMsg] = useState('')
  const patch = (p: Parameters<typeof patchSimple>[1]) => setC(patchSimple('weather', p))
  return (
    <Shell icon={<CloudSun size={18} />} name="Weather" desc="Ask “weather in Chennai” or “mazhai varuma?”. No account needed." enabled={c.enabled} onToggle={(v) => patch({ enabled: v })}>
      <label className="block font-medium">Your city<input value={c.city ?? ''} onChange={(e) => patch({ city: e.target.value, lat: undefined, lon: undefined, place: undefined })} placeholder="Chennai" className={field} /></label>
      <Button onClick={async () => { setMsg(''); try { const w = await fetchWeather(); setMsg(`${w.place}: ${w.now.temp}°C, ${w.now.text}.`); setC(loadSimple('weather')) } catch (e) { setMsg(e instanceof PluginError ? e.message : 'Could not get the weather.') } }}>Test</Button>
      {msg && <p role="status">{msg}</p>}<p className="text-[11.5px] text-muted">Uses Open-Meteo (free). Only your city name is sent.</p>
    </Shell>
  )
}
function CurrencyRow() {
  const [c, setC] = useState(loadSimple('currency'))
  return <Shell icon={<Coins size={18} />} name="Currency" desc="Ask “100 usd to inr” or “dollar rate evlo?”. No account needed." enabled={c.enabled} onToggle={(v) => setC(patchSimple('currency', { enabled: v }))}><p className="text-[11.5px] text-muted">Uses Frankfurter (European Central Bank reference rates, updated on working days). Only the currencies are sent.</p></Shell>
}

/** Settings → Plugins. Every plugin is optional, off by default, and only reads. */
export function PluginsCard() {
  return (
    <Card className="space-y-3" data-testid="plugins-card">
      <h2 className="flex items-center gap-2 text-xl font-semibold"><Plug size={20} />Plugins</h2>
      <ZohoRow /><GoogleRow /><WeatherRow /><CurrencyRow />
    </Card>
  )
}
