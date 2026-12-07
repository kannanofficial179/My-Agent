import { useEffect, useState } from 'react'
import { Mail, Plug, Copy, Check } from 'lucide-react'
import { Badge, Button, Card } from '@/components/ui'
import { DCS, connect, disconnect, fetchUnread, isConnected, loadZoho, patchZoho, redirectUri, ZohoError, type ZohoConfig, type ZohoDc } from '@/plugins/zoho'

/** Settings → Plugins. Each plugin is optional, off by default, and only reads. Zoho Mail is the first one. */
export function PluginsCard() {
  const [c, setC] = useState<ZohoConfig>(loadZoho()); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [copied, setCopied] = useState(false)
  const refresh = () => setC(loadZoho())
  useEffect(() => {   // the sign-in window saves the token in this device's storage
    const h = () => refresh(); window.addEventListener('storage', h); window.addEventListener('focus', h); return () => { window.removeEventListener('storage', h); window.removeEventListener('focus', h) }
  }, [])
  const patch = (p: Partial<ZohoConfig>) => setC(patchZoho(p))
  const connected = isConnected(c)
  const test = async () => {
    setBusy(true); setMsg('')
    try { const r = await fetchUnread(3); setMsg(r.items.length ? `Connected${r.email ? ` as ${r.email}` : ''}. ${r.items.length} latest unread: ${r.items.map((m) => m.subject).join(' · ')}` : `Connected${r.email ? ` as ${r.email}` : ''}. No unread mail.`); refresh() }
    catch (e) { setMsg(e instanceof ZohoError ? e.message : 'Could not reach Zoho Mail.') }
    setBusy(false)
  }
  return (
    <Card className="space-y-3" data-testid="plugins-card">
      <h2 className="flex items-center gap-2 text-xl font-semibold"><Plug size={20} />Plugins</h2>
      <div className="rounded-2xl bg-surface-2 p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Mail size={18} /></span>
            <div className="min-w-0"><div className="text-[15px] font-semibold">Zoho Mail</div><div className="text-[12.5px] text-muted">Ask the assistant “any new mails?” — read-only.</div></div></div>
          <label className="relative inline-flex shrink-0 cursor-pointer items-center"><input type="checkbox" role="switch" aria-label="Zoho Mail plugin" checked={c.enabled} onChange={(e) => patch({ enabled: e.target.checked })} className="peer sr-only" />
            <span className="h-6 w-11 rounded-full bg-line transition peer-checked:bg-accent after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" /></label>
        </div>
        {c.enabled && (
          <div className="mt-3 space-y-3 text-[13px]">
            <div className="flex flex-wrap items-center gap-2"><Badge>{connected ? `Connected${c.email ? ` · ${c.email}` : ''}` : c.token ? 'Sign-in expired' : 'Not connected'}</Badge></div>
            <label className="block font-medium">Zoho data centre
              <select value={c.dc} onChange={(e) => patch({ dc: e.target.value as ZohoDc })} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[14px]">{DCS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
            <label className="block font-medium">Client ID
              <input value={c.clientId} onChange={(e) => patch({ clientId: e.target.value.trim() })} placeholder="1000.XXXXXXXXXXXXXXXX" autoCapitalize="off" spellCheck={false} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[14px]" /></label>
            <div className="rounded-xl bg-bg p-3 text-[12.5px] text-muted">
              <b className="text-ink">One-time setup</b>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4"><li>Open the Zoho API Console (api-console.zoho.{c.dc}) → <b>Add Client</b> → <b>Client-based Applications</b>.</li>
                <li>Set the <b>Authorized Redirect URI</b> to the address below, and the home page URL to this site.</li><li>Paste the Client ID here, then tap Connect and allow read access to your mail.</li></ol>
              <div className="mt-2 flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded-lg bg-surface-2 px-2 py-1.5 text-[12px] text-ink">{redirectUri()}</code>
                <button aria-label="Copy redirect address" onClick={() => { void navigator.clipboard?.writeText(redirectUri()); setCopied(true); setTimeout(() => setCopied(false), 1500) }} className="grid h-8 w-8 place-items-center rounded-lg bg-surface-2">{copied ? <Check size={14} /> : <Copy size={14} />}</button></div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => { const r = connect(); setMsg(r.ok ? 'Finish signing in on the Zoho window, then come back here.' : r.error) }}>{connected ? 'Reconnect' : 'Connect'}</Button>
              {connected && <Button onClick={() => void test()} disabled={busy}>{busy ? 'Checking…' : 'Check new mail'}</Button>}
              {c.token && <Button variant="ghost" onClick={() => { disconnect(); refresh(); setMsg('Disconnected. The sign-in was removed from this device.') }}>Disconnect</Button>}
            </div>
            {msg && <p role="status" className="text-[13px]">{msg}</p>}
            <p className="text-[11.5px] text-muted">Hobbay only reads your mail. Zoho sign-ins from this method last about an hour — tap Reconnect when it expires. Your token stays on this device.</p>
          </div>
        )}
      </div>
    </Card>
  )
}
