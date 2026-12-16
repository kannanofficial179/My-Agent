import { useEffect, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { Check, Copy, Hash, Link2, Nfc as NfcIcon, Pause, Play, QrCode as QrIcon, RefreshCw, ScanLine, ShieldAlert, X } from 'lucide-react'
import { Button, cx } from '@/components/ui'
import { PhoneStage, type StageMode } from './PhoneStage'
import { QrCard, Scanner } from './Qr'
import { Review } from './Review'
import { Picker } from './Picker'
import { acceptReply, answerIncoming, cancelTransfer, clearError, confirmCode, connectPending, finishReview, joinAny, joinByCode, linkFor, pauseTransfer, reset, sendStaged, shareMore, stage, startReceive, startSend, useShare, codeFromText } from '../manager'
import { Link } from 'react-router-dom'
import { networkSteps } from '../netHelp'
import { block, deviceKind, useShareSettings } from '../settings'
import { cleanCode, prettyCode, CODE_LEN, guessLock, signalingStatus } from '../signaling'
import { nfcSupport, readTag, writeTag, NfcError } from '../nfc'

const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`)
function useCountdown(until: number | null) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { if (!until) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [until])
  return until ? Math.max(0, Math.round((until - now) / 1000)) : null
}
const Title = ({ title, sub }: { title: string; sub?: string }) => <div className="mb-3 text-center"><h2 className="text-[19px] font-semibold tracking-tight">{title}</h2>{sub && <p className="m-meta mt-0.5">{sub}</p>}</div>
const Panel = ({ children, className }: { children: React.ReactNode; className?: string }) => <div className={cx('rounded-[26px] border border-line bg-surface-1 p-4 shadow-[0_14px_40px_-26px_rgba(90,68,26,.5)] backdrop-blur-xl', className)}>{children}</div>

function CodeEntry({ label, onSubmit, hint }: { label: string; onSubmit: (text: string) => Promise<string | null>; hint?: string }) {
  const [text, setText] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const go = async (t: string) => { setBusy(true); setErr(''); const e = await onSubmit(t); setBusy(false); if (e) setErr(e) }
  return (
    <div className="space-y-3">
      <Scanner onText={(t) => void go(t)} hint={hint} />
      <label className="block"><span className="m-label">Or paste the code or link</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="Pairing code" placeholder="Paste here" className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-[13px] outline-none focus:border-accent" /></label>
      <Button variant="primary" disabled={busy || !text.trim()} onClick={() => void go(codeFromText(text))}>{busy ? 'Checking…' : label}</Button>
      {err && <p role="alert" className="text-[13px] text-bad">{err}</p>}
    </div>
  )
}

function NetHelp({ same, onRetry }: { same: boolean; onRetry: () => void }) {
  const h = networkSteps(same)
  return <div className="mx-auto mt-3 max-w-sm rounded-2xl bg-surface-2/70 p-3 text-left"><p className="text-[13.5px] font-semibold">{h.headline}</p>
    <ul className="mt-1.5 space-y-2">{h.steps.map((st, i) => <li key={i} className="text-[13px] text-ink-2">{st.text}{st.action === 'retry' && <button onClick={onRetry} className="ml-1.5 font-semibold text-accent underline">Try again</button>}{st.action && st.action !== 'retry' && <Link to={`/settings?s=share`} className="ml-1.5 font-semibold text-accent underline">{st.action === 'rename' ? 'Rename' : 'Open settings'}</Link>}</li>)}</ul>
    <p className="m-meta mt-2">Bluetooth can’t be used: browsers can’t send files over Bluetooth, and a web app can’t turn Wi-Fi or Bluetooth on for you.</p></div>
}

/** Average speed since the transfer began, measured from real bytes and time. */
function Speed({ bytes, startedAt }: { bytes: number; startedAt: number }) {
  const secs = Math.max(0.5, (Date.now() - startedAt) / 1000)
  if (bytes <= 0) return null
  return <p className="m-meta mt-0.5">{size(Math.round(bytes / secs))}/s</p>
}
/** Each file with how much of it has gone, from the running total over the files' sizes in order. */
function FileList({ offer, bytes }: { offer: { parts: { name?: string; size?: number }[] } | null; bytes: number }) {
  const parts = offer?.parts ?? []
  if (parts.length < 2 || parts.length > 40) return null
  let before = 0
  return <ul className="mx-auto mt-3 max-h-40 w-full max-w-sm space-y-1.5 overflow-auto text-left">{parts.map((pt, i) => {
    const sz = pt.size ?? 0; const done = Math.max(0, Math.min(sz, bytes - before)); before += sz; const r = sz ? done / sz : bytes >= before ? 1 : 0
    return <li key={i} className="text-[12.5px]"><div className="flex justify-between gap-2"><span className="truncate">{pt.name ?? `Item ${i + 1}`}</span><span className="m-meta shrink-0">{Math.round(r * 100)}%</span></div><div className="h-1 overflow-hidden rounded-full bg-black/5"><div className="h-full bg-accent/70" style={{ width: `${r * 100}%` }} /></div></li>
  })}</ul>
}

/** The short code typed on the joining device. Five wrong tries lock entry for five minutes on this device. */
function ShortCodeEntry() {
  const [v, setV] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const sig = signalingStatus(); const lock = guessLock()
  const go = async () => { setBusy(true); setErr(''); const e = await joinByCode(v); setBusy(false); if (e) setErr(e) }
  if (!sig.ok) return <p className="m-meta">{sig.message}</p>
  return (
    <div>
      <label className="m-label" htmlFor="short-code">Enter the code shown on the other device</label>
      <div className="mt-1.5 flex gap-2"><input id="short-code" inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} value={prettyCode(cleanCode(v).padEnd(CODE_LEN, '·')).replace(/·/g, '').replace(/-$/, '')} onChange={(e) => setV(cleanCode(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter' && cleanCode(v).length === CODE_LEN) void go() }} placeholder="ABCD-EFGH" aria-label="Pairing code" className="h-12 min-w-0 flex-1 rounded-2xl border border-line bg-bg px-4 text-center font-mono text-[20px] tracking-[.2em] outline-none focus:border-accent" />
        <Button variant="primary" size="lg" disabled={busy || cleanCode(v).length !== CODE_LEN || lock > 0} onClick={() => void go()}>{busy ? '…' : 'Connect'}</Button></div>
      {lock > 0 && <p role="alert" className="mt-1.5 text-[13px] text-bad">Too many wrong codes. Try again in {Math.ceil(lock / 60)} minute{lock > 60 ? 's' : ''}.</p>}
      {err && <p role="alert" className="mt-1.5 text-[13px] text-bad">{err}</p>}
    </div>
  )
}

/** The NFC step. Honest: tags only, and only where Web NFC exists. Permission is asked when the button is pressed. */
function NfcStep({ write, url, onUnavailable }: { write?: boolean; url?: string; onUnavailable: () => void }) {
  const [msg, setMsg] = useState(''); const [on, setOn] = useState(false)
  const run = async () => {
    setMsg(''); setOn(true); const c = new AbortController(); const t = setTimeout(() => c.abort(), 30_000)
    try {
      if (write && url) { setMsg('Hold your phone to an NFC tag…'); await writeTag(url, { signal: c.signal }); setMsg('Written. On the other phone choose Receive → NFC and tap the same tag.') }
      else { setMsg('Hold your phone to the tag…'); await readTag((u) => { c.abort(); setOn(false); void joinAny(u).then((e) => e && setMsg(e)) }, { signal: c.signal, onError: setMsg }) }
    } catch (e) { setMsg(e instanceof NfcError ? e.message : 'NFC didn’t work.') } finally { clearTimeout(t); setOn(false) }
  }
  return (
    <Panel className="text-center">
      <span className="mx-auto mb-2 grid h-11 w-11 place-items-center rounded-full bg-gold/15 text-accent"><NfcIcon size={20} /></span>
      <p className="text-[15px] font-semibold">{write ? 'Write the pairing link to an NFC tag' : 'Tap an NFC tag'}</p>
      <p className="m-meta mx-auto mt-1 max-w-xs">Browsers can read and write NFC <em>tags</em>; they can’t exchange data by touching two phones. The tag only holds a short-lived pairing link.</p>
      <div className="mt-3 flex justify-center gap-2"><Button variant="primary" onClick={() => void run()} disabled={on}>{on ? 'Waiting for tag…' : write ? 'Write to tag' : 'Read tag'}</Button><Button variant="ghost" onClick={onUnavailable}>Use QR instead</Button></div>
      {msg && <p role="status" className="mt-2 text-[13px]">{msg}</p>}
    </Panel>
  )
}

export function Flow({ onHome }: { onHome: () => void }) {
  const s = useShare(); const me = useShareSettings((x) => x.deviceName); const left = useCountdown(s.expiresAt); const still = !!useReducedMotion()
  const nfc = nfcSupport()
  const [method, setMethod] = useState<'nfc' | 'qr'>(nfc.ok ? 'nfc' : 'qr')
  const [paused, setPaused] = useState(false); const [remember, setRemember] = useState(false); const [copied, setCopied] = useState(false); const [alt, setAlt] = useState<string | null>(null)
  useEffect(() => { if (s.role === 'send' && s.phase === 'show-code' && s.staged) void linkFor(s.staged).then(setAlt); else setAlt(null) }, [s.role, s.phase, s.staged])
  const ratio = s.progress && s.progress.total ? s.progress.bytes / s.progress.total : 0
  const mode: StageMode = s.phase === 'failed' ? 'error' : s.phase === 'done' || s.phase === 'review' ? 'done'
    : s.phase === 'sending' || s.phase === 'receiving' ? 'transferring'
    : ['verify', 'ready', 'waiting-answer', 'incoming'].includes(s.phase) ? 'connected'
    : s.phase === 'connecting' || s.phase === 'show-reply' ? 'linking' : s.phase === 'found' ? 'found' : s.phase === 'idle' ? 'idle' : 'searching'
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* clipboard blocked */ } }
  const methods = ['QR code', 'Direct connection', nfc.ok ? 'NFC tags' : null].filter(Boolean).join(' · ')
  const again = () => { clearError(); s.role === 'receive' ? startReceive() : void startSend() }
  const incomingName = s.incoming?.parts.length === 1 ? s.incoming.parts[0].name : s.incoming?.title
  const doing = s.role === 'send' ? s.sentOffer : s.incoming

  return (
    <div className="mx-auto w-full max-w-[520px] pb-4">
      <PhoneStage youKind={deviceKind()} peerKind={s.peerKind} mode={mode} progress={ratio} you={me} peer={s.peer?.name} direction={s.intent === 'receive' ? 'receive' : 'send'} nfc={{ ok: nfc.ok, text: nfc.ok ? 'NFC ready' : 'NFC unavailable on this browser/device' }} />
      <div className="mt-5 space-y-4" aria-live="polite">
        {s.phase === 'idle' && s.role === null && (
          <div className="space-y-3">
            <Title title={s.intent === 'receive' ? 'Receive files' : s.staged ? `Send ${s.staged.offer.summary}` : 'Connect a device'} sub="Pick how the two devices meet. Files go straight between them." />
            {([[deviceKind() === 'laptop' ? 'host' : 'join', deviceKind() === 'laptop'], [deviceKind() === 'laptop' ? 'join' : 'host', false]] as const).map(([k, primary]) => k === 'host'
              ? <button key={k} onClick={() => void startSend(s.intent)} className={cx('glass flex w-full items-center gap-4 rounded-3xl p-4 text-left transition hover:bg-surface-2', primary && 'ring-1 ring-gold/60')}><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold/15 text-accent"><QrIcon size={20} /></span><span><span className="block text-[16px] font-semibold">Show a QR code and pairing code</span><span className="m-meta block">The other device scans it or types the code</span></span></button>
              : <button key={k} onClick={() => startReceive(s.intent)} className={cx('glass flex w-full items-center gap-4 rounded-3xl p-4 text-left transition hover:bg-surface-2', primary && 'ring-1 ring-gold/60')}><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gold/15 text-accent">{deviceKind() === 'laptop' ? <Hash size={20} /> : <ScanLine size={20} />}</span><span><span className="block text-[16px] font-semibold">Scan a QR code or enter a code</span><span className="m-meta block">Use the code shown on the other device</span></span></button>)}
          </div>
        )}
        {s.phase === 'making-code' && <p role="status" className="text-center text-[14px] text-muted">Preparing a secure, one-time code…</p>}

        {s.role === 'send' && s.phase === 'show-code' && s.code && (<>
          <Title title="Looking for nearby devices…" sub={s.shortCode ? 'Waiting for the other device — it will connect by itself' : `Discovery: ${methods}`} />
          <div role="tablist" aria-label="Pairing method" className="mx-auto flex w-fit gap-1 rounded-full bg-surface-2/80 p-1">
            {([['nfc', 'NFC', NfcIcon], ['qr', 'QR code', QrIcon]] as const).map(([id, text, Icon]) => <button key={id} role="tab" aria-selected={method === id} disabled={id === 'nfc' && !nfc.ok} onClick={() => setMethod(id)} className={cx('flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-medium transition disabled:opacity-40', method === id ? 'bg-ink text-bg shadow-sm' : 'text-muted')}><Icon size={13} />{text}</button>)}
          </div>
          {!nfc.ok && <p className="m-meta text-center">{nfc.message}</p>}
          {s.shortCode && !s.expired && <Panel className="text-center"><p className="m-label">Pairing code</p><p aria-label={`Pairing code ${s.shortCode.split('').join(' ')}`} className="mt-1 font-mono text-[34px] font-semibold tracking-[.18em] text-accent">{prettyCode(s.shortCode)}</p><p className="m-meta">Type this on the other device{left !== null ? ` · expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''}</p><Button size="sm" className="mt-2" onClick={() => void copy(s.shortCode!)} icon={copied ? <Check size={13} /> : <Copy size={13} />}>{copied ? 'Copied' : 'Copy code'}</Button></Panel>}
          {s.note && !s.shortCode && <p className="m-meta text-center">{s.note}</p>}
          {method === 'nfc' && nfc.ok ? <NfcStep write url={s.url ?? undefined} onUnavailable={() => setMethod('qr')} /> : <QrCard text={s.url ?? s.code} label="Pairing QR code" left={left} expired={s.expired} still={still} copied={copied} onCopy={() => void copy(s.url ?? s.code!)} onRefresh={() => void startSend()} />}
          {!s.expired && !s.shortCode && <Panel><Title title="Then enter their reply" sub="After the other device joins, it shows a reply. Scan or paste it here." /><CodeEntry label="Connect" onSubmit={acceptReply} /></Panel>}
          {alt && !s.expired && <Panel className="text-[13px]"><p className="flex items-center gap-2 font-medium"><Link2 size={14} />Can’t connect the devices?</p><p className="m-meta mt-1">This is small enough to share as a link. Anyone with the link can read it; the receiver still reviews it before saving.</p><Button size="sm" className="mt-2" onClick={() => void copy(alt)}>Copy share link</Button></Panel>}
        </>)}

        {s.role === 'receive' && s.phase === 'joining' && (<>
          <Title title="Looking for nearby devices…" sub={`Discovery: ${methods}`} />
          <div role="tablist" aria-label="Pairing method" className="mx-auto flex w-fit gap-1 rounded-full bg-surface-2/80 p-1">
            {([['nfc', 'NFC', NfcIcon], ['qr', 'Scan / paste', QrIcon]] as const).map(([id, text, Icon]) => <button key={id} role="tab" aria-selected={method === id} disabled={id === 'nfc' && !nfc.ok} onClick={() => setMethod(id)} className={cx('flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-medium transition disabled:opacity-40', method === id ? 'bg-ink text-bg shadow-sm' : 'text-muted')}><Icon size={13} />{text}</button>)}
          </div>
          {!nfc.ok && <p className="m-meta text-center">{nfc.message}</p>}
          {method === 'nfc' && nfc.ok ? <NfcStep onUnavailable={() => setMethod('qr')} /> : <><Panel><ShortCodeEntry /></Panel><Panel><CodeEntry label="Find device" onSubmit={joinAny} hint="Or open the QR code with your camera app — Hobbay opens by itself." /></Panel></>}
        </>)}

        {s.phase === 'found' && (
          <Panel className="text-center"><p className="m-label">Nearby device found</p><h3 className="my-1 text-[22px] font-semibold tracking-tight">{s.peer?.name}</h3><p className="m-meta">Wants to pair with you. Nothing is shared until you both confirm.</p>
            <div className="mt-4 flex justify-center gap-2"><Button variant="primary" size="lg" onClick={() => void connectPending()}>Connect</Button><Button variant="ghost" onClick={reset}>Not now</Button></div></Panel>
        )}
        {s.role === 'receive' && s.phase === 'show-reply' && s.code && (<>
          <Title title={`Connecting to ${s.peer?.name ?? 'the sender'}`} sub="Show this reply to the sender so they can finish pairing" />
          <QrCard text={s.url ?? s.code} label="Reply QR code" left={left} expired={s.expired} still={still} copied={copied} onCopy={() => void copy(s.code!)} onRefresh={reset} />
        </>)}
        {s.phase === 'connecting' && <p role="status" className="text-center text-[14px] text-muted">Connecting securely to {s.peer?.name ?? 'the other device'}…</p>}

        {s.phase === 'verify' && s.sas && (
          <Panel className="text-center"><p className="m-label">Connected to {s.peer?.name}</p><p aria-label={`Verification number ${s.sas}`} className="my-2 font-mono text-[40px] font-semibold tracking-[.14em] text-accent">{s.sas}</p>
            <p className="m-meta">Both screens must show the same number. If they differ, someone may be in the middle — choose “Different”.</p>
            <label className="mx-auto mt-3 flex w-fit items-center gap-2 text-[13px]"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="accent-[var(--accent)]" />Remember this device</label>
            <div className="mt-3 flex justify-center gap-2"><Button variant="primary" onClick={() => confirmCode(true, remember)}>Same number</Button><Button variant="danger" onClick={() => confirmCode(false)}>Different</Button></div></Panel>
        )}

        {s.phase === 'ready' && (<>
          <Title title={`Connected to ${s.peer?.name}`} sub={s.staged ? 'Review, then send' : 'Send something, or wait — they may send you something'} />
          {s.error && <p role="alert" className="rounded-2xl bg-bad/10 p-3 text-center text-[13px] text-bad">{s.error.message || 'That wasn’t sent. You can try again.'}</p>}
          {s.staged ? (
            <Panel className="text-center"><p className="m-label">Ready to send</p><h3 className="m-h2 mt-0.5 break-words">{s.staged.offer.title}</h3><p className="m-meta">{s.staged.offer.summary} · {size(s.staged.offer.totalBytes)}</p>
              <ul className="mx-auto mt-2 max-w-xs space-y-0.5 text-left text-[12.5px] text-muted">{s.staged.offer.parts.filter((p) => p.role === 'file').slice(0, 4).map((p) => <li key={p.name} className="flex justify-between gap-3"><span className="truncate">{p.name}</span><span className="shrink-0">{size(p.size)}</span></li>)}</ul>
              <div className="mt-4 flex justify-center gap-2"><Button variant="primary" size="lg" onClick={() => void sendStaged()}>Send to {s.peer?.name}</Button><Button variant="ghost" onClick={() => stage(null)}>Change</Button></div></Panel>
          ) : s.intent === 'receive' ? <Panel className="text-center"><p className="font-semibold">Waiting for {s.peer?.name} to send files</p><p className="m-meta mt-1">You’ll see what they want to send and choose whether to accept. Want to send something instead?</p><Button size="sm" className="mt-2" onClick={() => useShare.setState({ intent: 'send' })}>Choose files to send</Button></Panel> : <Panel><Picker onPrepared={(p) => stage(p)} /></Panel>}
        </>)}

        {s.phase === 'waiting-answer' && <Panel className="text-center"><p className="font-semibold">Waiting for {s.peer?.name} to accept</p><p className="m-meta">Nothing has been sent yet.</p><div className="mt-3"><Button variant="ghost" onClick={cancelTransfer} icon={<X size={14} />}>Cancel</Button></div></Panel>}

        {s.phase === 'incoming' && s.incoming && (
          <Panel><p className="m-label">Incoming from</p><h3 className="text-[20px] font-semibold tracking-tight">{s.peer?.name}</h3>
            <dl className="my-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[14px]"><dt className="text-muted">Content</dt><dd className="font-medium [overflow-wrap:anywhere]">{s.incoming.title}</dd><dt className="text-muted">Type</dt><dd>{s.incoming.kind}</dd><dt className="text-muted">Items</dt><dd>{s.incoming.summary}</dd><dt className="text-muted">Size</dt><dd>{size(s.incoming.totalBytes)}</dd></dl>
            {s.incoming.sensitive && <p className="mb-3 flex items-start gap-2 rounded-xl bg-warn/10 p-2.5 text-[13px] text-warn"><ShieldAlert size={15} className="mt-0.5 shrink-0" />Personal content — it is only saved if you choose to after reviewing.</p>}
            <div className="flex flex-wrap gap-2"><Button variant="primary" onClick={() => answerIncoming(true)}>Accept</Button><Button onClick={() => answerIncoming(false)}>Decline</Button><Button variant="ghost" onClick={() => { if (s.peer) block(s.peer); answerIncoming(false) }}>Block device</Button></div></Panel>
        )}

        {(s.phase === 'sending' || s.phase === 'receiving') && s.progress && (
          <Panel className="text-center"><p className="m-label">{s.role === 'send' ? `Sending to ${s.peer?.name}` : `Receiving from ${s.peer?.name}`}</p>
            <p className="mt-0.5 break-words text-[15px] font-semibold">{s.role === 'send' ? (s.staged?.offer.title ?? doing?.title) : incomingName}</p>
            <p className="m-meta mt-1">{s.progress.phase === 'verifying' ? 'Verifying every part…' : `${size(s.progress.bytes)} of ${size(s.progress.total)} · ${Math.round(ratio * 100)}%`}</p>
            <div role="progressbar" aria-label="Transfer progress" aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100} className="mx-auto mt-3 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-black/5"><div className="h-full rounded-full bg-gradient-to-r from-gold to-accent transition-[width] duration-300" style={{ width: `${ratio * 100}%` }} /></div>
            <Speed bytes={s.progress.bytes} startedAt={s.progress.startedAt} />
            <FileList offer={s.role === 'send' ? (s.sentOffer ?? s.staged?.offer ?? null) : s.incoming} bytes={s.progress.bytes} />
            <div className="mt-3 flex justify-center gap-2">{s.role === 'send' && <Button size="sm" onClick={() => { pauseTransfer(!paused); setPaused(!paused) }} icon={paused ? <Play size={13} /> : <Pause size={13} />}>{paused ? 'Resume' : 'Pause'}</Button>}<Button size="sm" variant="ghost" onClick={cancelTransfer} icon={<X size={13} />}>Cancel</Button></div></Panel>
        )}

        {s.phase === 'review' && s.received && <Panel><Review received={s.received} onDone={finishReview} /></Panel>}

        {s.phase === 'done' && s.lastRecord && (
          <Panel className="text-center"><span className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full bg-good text-white"><Check size={20} /></span><h3 className="text-[19px] font-semibold tracking-tight">Delivered and verified</h3>
            <p className="m-meta mt-0.5">{s.peer?.name} confirmed everything arrived intact.</p>
            <p className="mt-3 break-words text-[14px] font-medium">{s.lastRecord.title}</p><p className="m-meta">{s.sentOffer?.summary ?? `${s.lastRecord.count} item${s.lastRecord.count === 1 ? '' : 's'}`} · {size(s.lastRecord.bytes)}</p>
            {s.sentOffer && s.sentOffer.parts.filter((p) => p.role === 'file').length > 0 && <ul className="mx-auto mt-2 max-w-xs space-y-0.5 text-left text-[12.5px] text-muted">{s.sentOffer.parts.filter((p) => p.role === 'file').slice(0, 5).map((p) => <li key={p.name} className="flex justify-between gap-3"><span className="truncate">{p.name}</span><span className="shrink-0">{size(p.size)}</span></li>)}</ul>}
            <div className="mt-4 flex justify-center gap-2"><Button variant="primary" onClick={() => { reset(); onHome() }}>Done</Button><Button onClick={shareMore}>Share more</Button></div></Panel>
        )}

        {s.phase === 'failed' && s.error && (
          <Panel className="text-center" ><div role="alert"><h3 className="text-[19px] font-semibold tracking-tight">That didn’t work</h3><p className="m-meta mx-auto mt-1 max-w-xs">{s.error.message}</p>
            {s.error.code === 'connection-lost' && s.link === 'failed' && <NetHelp same={!!s.peer && s.peer.name === me} onRetry={again} />}
            <div className="mt-4 flex justify-center gap-2">{s.error.retryable && <Button variant="primary" icon={<RefreshCw size={14} />} onClick={again}>Try again</Button>}<Button variant="ghost" onClick={() => { reset(); onHome() }}>Close</Button></div></div></Panel>
        )}
        {['show-code', 'joining', 'found', 'show-reply', 'ready'].includes(s.phase) && <div className="text-center"><Button size="sm" variant="ghost" onClick={() => { reset(); onHome() }}>Stop sharing</Button></div>}
      </div>
    </div>
  )
}
