import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search, Mail, CloudSun, Coins, GitBranch, CheckSquare, KanbanSquare, FileText, Cloud, Send, MessagesSquare, MapPin, Music2, Webhook, Newspaper, Plug, type LucideIcon } from 'lucide-react'
import { Badge, Button, Card, cx } from '@/components/ui'
import { BUILTIN_PANELS } from './PluginsCard'
import { Confirm } from '@/settings/kit'
import { CATEGORIES, PLUGINS, pluginById, type Category, type PluginDef } from '@/plugins/center/catalog'
import { activity, connect, disconnect, stateOf, status, testConnection, type Status } from '@/plugins/center/manager'

const ICON: Record<string, LucideIcon> = { zoho: Mail, google: Mail, weather: CloudSun, currency: Coins, github: GitBranch, gitlab: GitBranch, todoist: CheckSquare, trello: KanbanSquare, asana: KanbanSquare, notion: FileText, dropbox: Cloud, telegram: Send, stackoverflow: MessagesSquare, maps: MapPin, spotify: Music2, 'youtube-music': Music2, 'apple-music': Music2, webhooks: Webhook, zapier: Webhook, news: Newspaper }
const LABEL: Record<Status, string> = { connected: 'Connected', ready: 'Ready', off: 'Off', setup: 'Setup required', error: 'Needs attention', planned: 'Not available' }
const TONE: Record<Status, string> = { connected: 'text-good', ready: 'text-good', off: 'text-muted', setup: 'text-accent', error: 'text-bad', planned: 'text-muted' }
const TABS = ['Discover', 'Connected', 'Available', 'Permissions', 'Activity'] as const
const when = (n?: number) => (n ? new Date(n).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : 'Never')
const live = (p: PluginDef) => ['connected', 'ready'].includes(status(p.id))

function Row({ p, onOpen }: { p: PluginDef; onOpen: () => void }) {
  const s = status(p.id); const Icon = ICON[p.id] ?? Plug
  return (
    <button onClick={onOpen} className={cx('flex w-full items-center gap-3 py-3 text-left transition active:scale-[0.99]', s === 'planned' && 'opacity-60')}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon size={19} strokeWidth={1.75} /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{p.name}</span><span className="line-clamp-2 text-[12.5px] leading-snug text-muted">{p.description}</span></span>
      <span className={cx('shrink-0 text-[11.5px] font-medium', TONE[s])}>{LABEL[s]}</span><ChevronRight size={16} className="shrink-0 text-muted" />
    </button>
  )
}

function Detail({ p, refresh }: { p: PluginDef; refresh: () => void }) {
  const [form, setForm] = useState<Record<string, string>>({}); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false); const [leaving, setLeaving] = useState(false)
  const s = status(p.id); const st = stateOf(p.id); const Builtin = p.kind === 'builtin' ? BUILTIN_PANELS[p.id as keyof typeof BUILTIN_PANELS] : null
  const done = (r: { ok: boolean; account?: string; error?: string }) => { setMsg({ ok: r.ok, text: r.ok ? `Verified: ${r.account}` : r.error ?? 'It didn’t work.' }); if (r.ok) setForm({}) }
  /** Whatever happens, the buttons come back: saving the token can fail too. */
  const attempt = (work: () => Promise<{ ok: boolean; account?: string; error?: string }>) => {
    if (busy) return
    setBusy(true); setMsg(null)
    void work().then(done, () => setMsg({ ok: false, text: 'That didn’t finish. Nothing was changed.' })).finally(() => { setBusy(false); refresh() })
  }
  return (
    <div className="space-y-3">
      <Card className="space-y-3">
        <div><h2 className="text-xl font-semibold">{p.name}</h2><p className="text-[13px] text-muted">{p.category} · {p.description}</p></div>
        <Badge>{LABEL[s]}{st.account ? ` · ${st.account}` : ''}</Badge>
        {!!p.permissions?.length && <div><h3 className="text-[13px] font-semibold">What it can access</h3><ul className="mt-1 list-disc pl-5 text-[13px] text-muted">{p.permissions.map((x) => <li key={x}>{x}</li>)}</ul></div>}
        {!!p.ops?.length && <div><h3 className="text-[13px] font-semibold">Ask Hobbay</h3><ul className="mt-1 space-y-0.5 text-[13px] text-muted">{p.ops.map((o) => <li key={o.id}>“{o.example}”{o.write ? ' (asks first)' : ''}</li>)}</ul></div>}
        {p.kind === 'token' && <p className="text-[12.5px] text-muted">Last success: {when(st.lastOk)}{st.error ? ` · Last error: ${st.error}` : ''}</p>}
      </Card>
      {Builtin && <Card><Builtin /></Card>}
      {p.kind === 'token' && (
        <Card className="space-y-3">
          {!!p.setup && <ol className="list-decimal space-y-0.5 pl-5 text-[12.5px] text-muted">{p.setup.map((x) => <li key={x}>{x}</li>)}</ol>}
          <form onSubmit={(e) => { e.preventDefault(); attempt(() => connect(p.id, form)) }} className="space-y-3">
            {p.fields!.map((f) => <label key={f.id} className="block text-[13px] font-medium">{f.label}<input type={f.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} value={form[f.id] ?? ''} onChange={(e) => setForm({ ...form, [f.id]: e.target.value })} placeholder={st.connectedAt ? 'Saved — type to replace' : ''} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-[14px]" /></label>)}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Checking…' : st.connectedAt ? 'Reconnect' : 'Connect'}</Button>
              {st.connectedAt && <Button type="button" disabled={busy} onClick={() => attempt(() => testConnection(p.id))}>Test connection</Button>}
              {st.connectedAt && <Button type="button" variant="ghost" disabled={busy} onClick={() => setLeaving(true)}>Disconnect</Button>}
            </div>
          </form>
          {msg && <p role="status" className={cx('text-[13px]', msg.ok ? 'text-good' : 'text-bad')}>{msg.text}</p>}
          <Confirm open={leaving} title={`Disconnect ${p.name}?`} confirmLabel="Disconnect" onClose={() => setLeaving(false)}
            onConfirm={async () => { await disconnect(p.id); setMsg({ ok: true, text: 'Disconnected. To revoke the token itself, delete it on the provider’s site.' }); refresh() }}>
            The saved token is deleted from this device. To use {p.name} again you’ll need to enter it again.
          </Confirm>
          <p className="text-[11.5px] text-muted">Encrypted and kept on this device; never in backups or cloud sync. Data goes straight to {p.name} when you ask for it.</p>
        </Card>
      )}
    </div>
  )
}

export function PluginCenter() {
  const [params] = useSearchParams(); const navigate = useNavigate()
  const [tab, setTab] = useState<(typeof TABS)[number]>('Discover'); const [q, setQ] = useState(''); const [cat, setCat] = useState<Category | 'All'>('All'); const [, setTick] = useState(0)
  const refresh = () => setTick((n) => n + 1)
  useEffect(() => { window.addEventListener('focus', refresh); return () => window.removeEventListener('focus', refresh) }, [])
  const open = pluginById(params.get('p') ?? '')
  const go = (id: string) => navigate(`?s=plugins&p=${id}`)
  if (open) return (
    <div className="set-in space-y-3" data-testid="plugins-card">
      <button onClick={() => (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0 ? navigate(-1) : navigate('?s=plugins', { replace: true }))} className="inline-flex items-center gap-1 text-[14px] font-medium text-accent"><ChevronLeft size={17} />All plugins</button>
      <Detail key={open.id} p={open} refresh={refresh} />
    </div>
  )
  const needle = q.trim().toLowerCase()
  const list = PLUGINS.filter((p) => (cat === 'All' || p.category === cat) && (!needle || `${p.name} ${p.description} ${p.category} ${p.ops?.map((o) => `${o.label} ${o.example}`).join(' ') ?? ''}`.toLowerCase().includes(needle)))
    .filter((p) => (tab === 'Connected' || tab === 'Permissions' ? live(p) : tab === 'Available' ? p.kind !== 'planned' && !live(p) : true))
  const rows = (items: PluginDef[]) => <Card className="divide-y divide-line !py-1">{items.map((p) => <Row key={p.id} p={p} onOpen={() => go(p.id)} />)}</Card>
  const group = (title: string, items: PluginDef[]) => !!items.length && <section><h3 className="mb-1 px-1 text-[12px] font-semibold uppercase tracking-wider text-muted">{title}</h3>{rows(items)}</section>
  const log = tab === 'Activity' ? activity() : []
  return (
    <div className="set-in space-y-3" data-testid="plugins-card">
      <div role="tablist" aria-label="Plugin views" className="glass flex gap-0.5 overflow-x-auto rounded-2xl p-1">{TABS.map((x) => <button key={x} role="tab" aria-selected={tab === x} onClick={() => setTab(x)} className={cx('h-9 min-w-0 grow rounded-xl px-1 text-[11px] font-medium tracking-tight transition sm:px-3 sm:text-[13px]', tab === x ? 'bg-ink text-bg' : 'text-muted')}>{x}</button>)}</div>
      {tab !== 'Activity' && <>
        <div className="relative"><Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input type="search" aria-label="Search plugins" placeholder="Search by name or what it does" value={q} onChange={(e) => setQ(e.target.value)} className="w-full rounded-2xl border border-line bg-surface py-2.5 pl-10 pr-3 text-[14px]" /></div>
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Categories">{(['All', ...CATEGORIES] as const).map((c) => <button key={c} aria-pressed={cat === c} onClick={() => setCat(c)} className={cx('h-8 shrink-0 rounded-full px-3 text-[12.5px] font-medium', cat === c ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-muted')}>{c}</button>)}</div>
      </>}
      {tab === 'Activity' ? (
        <Card className="divide-y divide-line !py-1">{log.length ? log.map((a, i) => <div key={i} className="py-2.5 text-[13px]"><span className={a.ok ? 'text-good' : 'text-bad'}>{a.ok ? '✓' : '✗'}</span> <b>{pluginById(a.plugin)?.name}</b> · {a.what}<span className="block text-[11.5px] text-muted">{when(a.at)}{a.detail ? ` · ${a.detail}` : ''}</span></div>) : <p className="py-3 text-sm text-muted">No plugin activity yet.</p>}</Card>
      ) : !list.length ? <Card><p className="text-sm text-muted">{tab === 'Connected' || tab === 'Permissions' ? 'Nothing is connected yet.' : 'No plugins match.'}</p></Card>
        : tab === 'Permissions' ? list.map((p) => <Card key={p.id} className="space-y-1"><button onClick={() => go(p.id)} className="flex w-full items-center justify-between text-[15px] font-semibold">{p.name}<span className="text-[12.5px] font-medium text-accent">Manage</span></button><ul className="list-disc pl-5 text-[13px] text-muted">{p.permissions?.map((x) => <li key={x}>{x}</li>)}</ul></Card>)
          : tab === 'Discover' && !needle && cat === 'All' ? <>{group('Featured', list.filter((p) => p.featured))}{group('More integrations', list.filter((p) => !p.featured && p.kind !== 'planned'))}{group('Planned — not built yet', list.filter((p) => p.kind === 'planned'))}</>
            : rows(list)}
    </div>
  )
}
