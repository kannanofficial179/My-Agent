import { useEffect, useState, type ReactNode } from 'react'
import { Mail, Copy, Check, CloudSun, Coins, CalendarDays } from 'lucide-react'
import { Badge, Button } from '@/components/ui'
import { Action, Confirm, Switch } from '@/settings/kit'
import { DCS, connect, disconnect, fetchUnread, isConnected, lastingClient, loadZoho, patchZoho, redirectUri, ZohoError, type ZohoConfig, type ZohoDc } from '@/plugins/zoho'
import { googleConnect, googleConnected, googleDisconnect, googleRedirect, loadGoogle, patchGoogle, fetchGmailUnread, GoogleError, type GoogleConfig } from '@/plugins/google'
import { fetchWeather, loadSimple, patchSimple, PluginError } from '@/plugins/keyless'

const field = 'mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[14px]'
function Shell({ icon, name, desc, enabled, onToggle, children }: { icon: ReactNode; name: string; desc: string; enabled: boolean; onToggle: (v: boolean) => void; children?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-surface-2 p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">{icon}</span>
          <div className="min-w-0"><div className="text-[15px] font-semibold">{name}</div><div className="text-[12.5px] text-muted">{desc}</div></div></div>
        <Switch label={`${name} plugin`} checked={enabled} onChange={onToggle} />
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

function Disconnect({ name, run }: { name: string; run: () => void }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button variant="ghost" onClick={() => setOpen(true)}>Disconnect</Button>
    <Confirm open={open} title={`Disconnect ${name}?`} confirmLabel="Disconnect" onConfirm={run} onClose={() => setOpen(false)}>The saved sign-in is removed from this device. You can connect again at any time.</Confirm>
  </>
}

function ZohoRow() {
  const [c, setC] = useState<ZohoConfig>(loadZoho()); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const refresh = () => setC(loadZoho()); useStorageSync(refresh)
  const patch = (p: Partial<ZohoConfig>) => setC(patchZoho(p)); const connected = isConnected(c)
  // whether this address has the Zoho keys on its server: it decides which Zoho client is used, and so what Zoho must have registered
  const [server, setServer] = useState<string | null | undefined>(undefined)
  const addedKey = `hobbay-zoho-uri:${redirectUri()}|${c.dc}`; const [added, setAddedRaw] = useState(() => { try { return localStorage.getItem(addedKey) === '1' } catch { return false } })
  useEffect(() => { try { setAddedRaw(localStorage.getItem(addedKey) === '1') } catch { setAddedRaw(false) } }, [addedKey])
  const setAdded = (v: boolean) => { setAddedRaw(v); try { if (v) localStorage.setItem(addedKey, '1'); else localStorage.removeItem(addedKey) } catch { /* storage unavailable */ } }
  useEffect(() => { let live = true; void lastingClient().then((id) => { if (live) setServer(id) }); return () => { live = false } }, [])
  const test = async () => { setBusy(true); setMsg(''); try { const r = await fetchUnread(3); setMsg(r.items.length ? `Connected${r.email ? ` as ${r.email}` : ''}. Latest unread: ${r.items.map((m) => m.subject).join(' · ')}` : `Connected${r.email ? ` as ${r.email}` : ''}. No unread mail.`); refresh() } catch (e) { setMsg(e instanceof ZohoError ? e.message : 'Could not reach Zoho Mail.') } setBusy(false) }
  return (
    <Shell icon={<Mail size={18} />} name="Zoho Mail" desc="Ask “any new mails?” — read-only." enabled={c.enabled} onToggle={(v) => patch({ enabled: v })}>
      <Badge>{connected ? `Connected${c.email ? ` · ${c.email}` : ''}` : c.token ? 'Sign-in expired' : 'Not connected'}</Badge>
      <label className="block font-medium">Zoho data centre<select value={c.dc} onChange={(e) => patch({ dc: e.target.value as ZohoDc })} className={field}>{DCS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
      {server === null && <label className="block font-medium">Client ID<input value={c.clientId} onChange={(e) => patch({ clientId: e.target.value.trim() })} placeholder="1000.XXXXXXXXXXXXXXXX" autoCapitalize="off" spellCheck={false} className={field} /></label>}
      <div className="rounded-xl bg-bg p-3 text-[12.5px] text-muted"><b className="text-ink">{server ? 'Long-lasting sign-in is set up here' : 'One-time setup'}</b>
        {server
          ? <p className="mt-1">This address uses your server’s Zoho client (ID ending <b className="text-ink">{server.slice(-6)}</b>). In api-console.zoho.{c.dc}, open that client and add the address below, exactly, to <b>Authorized Redirect URIs</b>. Zoho shows “Invalid Redirect Uri” until it is there.</p>
          : <ol className="mt-1 list-decimal space-y-0.5 pl-4"><li>Zoho API Console (api-console.zoho.{c.dc}) → <b>Add Client</b> → <b>Client-based Applications</b>.</li><li>Set the <b>Authorized Redirect URI</b> to the address below, exactly. Zoho shows “Invalid Redirect Uri” if it differs.</li><li>Paste the Client ID, tap Connect and allow read access.</li></ol>}
        <Copyable text={redirectUri()} />
        <p className="mt-1">Each address you open Hobbay from (live site, localhost) needs its own entry. Open Hobbay from the address you want to keep using, then copy this one.</p>
        <a href={`https://api-console.zoho.${c.dc}/`} target="_blank" rel="noreferrer" className="mt-1 inline-block font-medium text-accent underline">Open the Zoho API Console ({c.dc})</a>
        <details className="mt-2"><summary className="cursor-pointer font-medium text-ink">Still seeing “Invalid Redirect Uri”?</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4"><li>The entry must match to the letter: <b>https</b> or <b>http</b>, the same domain, no extra “/” or “#” at the end, and the file name <b>zoho-callback.html</b>.</li><li>The Zoho client must live in the same data centre as the one selected above (<b>{c.dc}</b>). A client made on zoho.com does not work on zoho.in.</li><li>Press <b>Update</b> or <b>Save</b> in the console after adding it. Changes can take a minute.</li><li>{server ? 'This sign-in needs a “Server-based Application” client.' : 'This sign-in needs a “Client-based Application” client.'}</li></ul></details></div>
      <label className="flex items-start gap-2 text-[12.5px]"><input type="checkbox" checked={added} onChange={(e) => setAdded(e.target.checked)} className="mt-0.5 h-4 w-4" /><span>I added this exact address in the Zoho API Console ({c.dc}).</span></label>
      <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={async () => { if (!added) { setMsg('Add the address above in the Zoho API Console first, then tick the box. Zoho refuses the sign-in until it is registered.'); return } setMsg('Opening Zoho sign-in…'); const r = await connect(); if (!r.ok) setMsg(r.error) }}>{connected ? 'Reconnect' : 'Connect'}</Button>
        {connected && <Button onClick={() => void test()} disabled={busy}>{busy ? 'Checking…' : 'Check new mail'}</Button>}{c.token && <Disconnect name="Zoho Mail" run={() => { disconnect(); refresh(); setMsg('Disconnected.') }} />}</div>
      {msg && <p role="status">{msg}</p>}
      <p className="text-[11.5px] text-muted">{c.refreshToken || server ? 'Read-only. This sign-in renews itself and stays until you disconnect.' : 'Read-only. Long-lasting sign-in is not set up at this address (ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET from a “Server-based” Zoho client), so Zoho ends the sign-in after about an hour.'} Tokens stay on this device.</p>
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
      <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={() => { const r = googleConnect(); setMsg(r.ok ? 'Opening Google sign-in…' : r.error) }}>{connected ? 'Reconnect' : 'Connect'}</Button>
        {connected && <Button onClick={() => void test()} disabled={busy}>{busy ? 'Checking…' : 'Check Gmail'}</Button>}{c.token && <Disconnect name="Google" run={() => { googleDisconnect(); refresh(); setMsg('Disconnected.') }} />}</div>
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
      <Action busyLabel="Testing…" onRun={async () => { setMsg(''); try { const w = await fetchWeather(); setMsg(`${w.place}: ${w.now.temp}°C, ${w.now.text}.`); setC(loadSimple('weather')) } catch (e) { setMsg(e instanceof PluginError ? e.message : 'Could not get the weather.') } }}>Test</Action>
      {msg && <p role="status">{msg}</p>}<p className="text-[11.5px] text-muted">Uses Open-Meteo (free). Only your city name is sent.</p>
    </Shell>
  )
}
function CurrencyRow() {
  const [c, setC] = useState(loadSimple('currency'))
  return <Shell icon={<Coins size={18} />} name="Currency" desc="Ask “100 usd to inr” or “dollar rate evlo?”. No account needed." enabled={c.enabled} onToggle={(v) => setC(patchSimple('currency', { enabled: v }))}><p className="text-[11.5px] text-muted">Uses Frankfurter (European Central Bank reference rates, updated on working days). Only the currencies are sent.</p></Shell>
}

/** The setup panels of the four original plugins, shown inside the plugin centre. */
export const BUILTIN_PANELS = { zoho: ZohoRow, google: GoogleRow, weather: WeatherRow, currency: CurrencyRow }
