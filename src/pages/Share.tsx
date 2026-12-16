import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams, Link } from 'react-router-dom'
import { ChevronLeft, History as HistoryIcon, Send, Settings as Cog, Smartphone, Download } from 'lucide-react'
import { Badge, Spinner } from '@/components/ui'
import { useShare, reset, stage, joinAny, joinByCode, installVisibilityGuard, receivedFromLink } from '@/share/manager'
import { useShareSettings } from '@/share/settings'
import { listRecords, type ShareRecord } from '@/share/history'
import { rtcSupported } from '@/share/rtc'
import { nfcSupport } from '@/share/nfc'
import { Picker } from '@/share/ui/Picker'
import { Flow } from '@/share/ui/Flow'
import { History } from '@/share/ui/History'
import { Review } from '@/share/ui/Review'
import { prepare } from '@/share/serialize'
import type { Received } from '@/share/protocol'
import { useLife } from '@/life/store'
import { usePA } from '@/pa/store'
import * as lib from '@/music/library'
import * as streaming from '@/streaming/library'
import { fromMusic, fromNotes, fromRoutines, fromRules, fromTasks, fromVideos } from '@/share/serialize'
import { getDb } from '@/db/db'

type View = 'home' | 'pick' | 'flow' | 'history' | 'import'

/** Share: a full page, not a modal. Everything on it reflects a real event from the share manager. */
export default function Share() {
  const nav = useNavigate(); const loc = useLocation(); const [q] = useSearchParams()
  const s = useShare(); const cfg = useShareSettings()
  const [view, setView] = useState<View>('home'); const [recent, setRecent] = useState<ShareRecord[]>([]); const [linked, setLinked] = useState<Received | null>(null); const [err, setErr] = useState('')
  useEffect(() => installVisibilityGuard(), [])
  useEffect(() => { void listRecords().then((r) => setRecent(r.slice(0, 3))) }, [view, s.phase])
  // opened from a QR code, an NFC tag or a link
  const path = loc.pathname
  useEffect(() => {
    const c = q.get('c') ?? q.get('r'); const d = q.get('d')
    if (path.endsWith('/join') && c) { setView('flow'); void (q.get('r') && !q.get('c') ? joinByCode(q.get('r')!) : joinAny(c)).then((e) => { if (e) { setErr(e); reset(); setView('home') } }); nav('/share', { replace: true }) }
    if (path.endsWith('/import') && d) { setView('import'); void receivedFromLink(d).then(setLinked).catch((e) => { setErr(e instanceof Error ? e.message : 'That link is not valid.'); setView('home') }); nav('/share', { replace: true }) }
  }, [path])   // eslint-disable-line react-hooks/exhaustive-deps
  // "Share" pressed in another module staged something
  useEffect(() => { if (q.get('go') === 'send' && s.staged) { setView('flow'); useShare.setState({ intent: 'send' }); nav('/share', { replace: true }) } }, [q, s.staged])   // eslint-disable-line react-hooks/exhaustive-deps
  const live = s.phase !== 'idle'
  const shown: View = live && view !== 'history' && view !== 'import' ? 'flow' : view

  const retry = async (r: ShareRecord) => {
    if (!r.retry) return; const ids = new Set(r.retry.ids)
    try {
      let p = null
      if (r.retry.kind === 'tasks') { await usePA.getState().load(); p = fromTasks(usePA.getState().tasks.filter((t) => ids.has(t.id))) }
      else if (r.retry.kind === 'notes') { await usePA.getState().load(); p = fromNotes(usePA.getState().notes.filter((t) => ids.has(t.id))) }
      else if (r.retry.kind === 'routines') { await useLife.getState().load(); p = fromRoutines(useLife.getState().routines.filter((t) => ids.has(t.id))) }
      else if (r.retry.kind === 'rules') { await useLife.getState().load(); p = fromRules(useLife.getState().rules.filter((t) => ids.has(t.id))) }
      else if (r.retry.kind === 'playlist' || r.retry.kind === 'song') { const [t, pl] = await Promise.all([lib.listTracks(), lib.listPlaylists()]); const list = pl.find((x) => ids.has(x.id)); p = await fromMusic(list?.name ?? 'Songs', list ? list.trackIds.map((i) => t.find((x) => x.id === i)).filter((x): x is NonNullable<typeof x> => !!x) : t.filter((x) => ids.has(x.id)), { playlist: list }) }
      else if (r.retry.kind === 'videos') { const [c, v] = await Promise.all([streaming.listCollections(), streaming.listVideos()]); const col = c.find((x) => ids.has(x.id)); p = col ? fromVideos(col.items.map((i) => v.find((x) => x.id === i.videoId)).filter((x): x is NonNullable<typeof x> => !!x), col) : fromVideos(v.filter((x) => ids.has(x.id))) }
      else if (r.retry.kind === 'chess') { const g = (await (await getDb()).get('games', [...ids][0])); if (g) { const { fromGame } = await import('@/share/serialize'); p = fromGame(g) } }
      if (!p) return setErr('That content no longer exists on this device.')
      stage(p); useShare.setState({ intent: 'send' }); setView('flow')
    } catch { setErr('That could not be prepared again.') }
  }
  void prepare

  const Tile = ({ icon, title, text, onClick, disabled }: { icon: React.ReactNode; title: string; text: string; onClick: () => void; disabled?: boolean }) => (
    <button onClick={onClick} disabled={disabled} className="glass flex w-full items-center gap-4 rounded-3xl p-5 text-left transition hover:bg-surface-2 active:scale-[.99] disabled:opacity-50">
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-gold/25 to-accent/20 text-accent">{icon}</span>
      <span className="min-w-0"><span className="block text-[17px] font-semibold">{title}</span><span className="m-meta block">{text}</span></span></button>)

  return (
    <div className="pb-10 max-lg:pb-16">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {shown !== 'home' && <button aria-label="Back" onClick={() => { if (live) reset(); setView('home'); setLinked(null) }} className="grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-surface-2"><ChevronLeft size={20} /></button>}
          <div className="min-w-0"><h1 className="m-page-title">Share</h1><p className="m-meta truncate">{shown === 'home' ? 'Send to a nearby device' : shown === 'pick' ? 'Choose what to send' : shown === 'history' ? 'History' : shown === 'import' ? 'Shared link' : 'Secure connection'}</p></div></div>
        <Link to="/settings?s=share" aria-label="Sharing settings" className="grid h-10 w-10 place-items-center rounded-full hover:bg-surface-2"><Cog size={18} /></Link>
      </div>
      {err && <p role="alert" className="mb-3 rounded-2xl bg-bad/10 p-3 text-[13px] text-bad">{err} <button onClick={() => setErr('')} className="underline">Dismiss</button></p>}

      {shown === 'home' && (
        <div className="space-y-4">
          <div className="glass rounded-3xl p-5">
            <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-gold to-accent text-white"><Smartphone size={20} /></span>
              <div className="min-w-0"><p className="m-row-title truncate">{cfg.deviceName}</p><p className="m-meta">{!cfg.enabled ? 'Sharing is off' : cfg.visibility === 'hidden' ? 'Hidden · not receiving' : cfg.visibility === 'approved' ? 'Approved devices only' : 'Anyone who pairs with you'}</p></div></div>
            <div className="mt-3 flex flex-wrap gap-1.5"><Badge tone={rtcSupported() ? 'good' : 'bad'}>{rtcSupported() ? 'Direct connection ready' : 'Direct connection unavailable'}</Badge><Badge tone="good">QR pairing</Badge><Badge tone={nfcSupport().ok ? 'gold' : 'muted'}>{nfcSupport().ok ? 'NFC tags available' : 'NFC unavailable here'}</Badge></div>
          </div>
          <Tile icon={<Send size={22} />} title="Send" text="Pick anything from Hobbay or your device" onClick={() => setView('pick')} disabled={!cfg.enabled} />
          <Tile icon={<Download size={22} />} title="Receive" text="Join a nearby device that is sending" onClick={() => { reset(); useShare.setState({ intent: 'receive' }); setView('flow') }} disabled={!cfg.enabled} />
          <Tile icon={<HistoryIcon size={22} />} title="History" text="Sent, received and shared items" onClick={() => setView('history')} />
          {recent.length > 0 && <section><h2 className="m-h2 mb-2">Recent activity</h2><ul className="space-y-1.5">{recent.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2/60 px-3.5 py-2.5"><span className="min-w-0"><span className="m-row-title block truncate">{r.title}</span><span className="m-meta block truncate">{r.dir === 'sent' ? 'To' : 'From'} {r.deviceName}</span></span><Badge tone={r.status === 'verified' ? 'good' : 'bad'}>{r.status}</Badge></li>)}</ul></section>}
          {!cfg.enabled && <p className="m-meta">Sharing is switched off. Turn it on in <Link to="/settings?s=share" className="underline">Settings</Link>.</p>}
        </div>
      )}
      {shown === 'pick' && <Picker onPrepared={(p) => { stage(p); useShare.setState({ intent: 'send' }); setView('flow') }} />}
      {shown === 'flow' && <Flow onHome={() => setView('home')} />}
      {shown === 'history' && <History onRetry={(r) => void retry(r)} />}
      {shown === 'import' && (linked ? <div className="mx-auto max-w-[520px] rounded-3xl border border-line bg-surface-1 p-5"><p className="m-meta mb-2">Opened from a shared link. Anyone could have made it, so review before saving.</p><Review received={linked} onDone={() => { setLinked(null); setView('home') }} /></div> : err ? null : <Spinner label="Reading link…" />)}
    </div>
  )
}
