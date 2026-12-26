import { useEffect, useState } from 'react'
import { Check, Download, Music2 } from 'lucide-react'
import { Button, Spinner, cx } from '@/components/ui'
import { commit, plan, type ImportOutcome, type ImportPlan } from '../serialize'
import type { Received } from '../protocol'
import { SAFE_IMAGE } from '../history'
import * as lib from '@/music/library'

const LABEL = { song: 'songs', playlist: 'songs', tasks: 'tasks', notes: 'notes', routines: 'routines', rules: 'rules', chess: 'positions', videos: 'videos', files: 'files' } as const

/** What arrived, already verified. Nothing is saved until the person ticks items and presses Save; existing data is never overwritten. */
export function Review({ received, onDone }: { received: Received; onDone: () => void }) {
  const [p, setP] = useState<ImportPlan | null>(null); const [err, setErr] = useState(''); const [chosen, setChosen] = useState<Set<string>>(new Set()); const [out, setOut] = useState<ImportOutcome | null>(null); const [busy, setBusy] = useState(false)
  useEffect(() => { let live = true; plan(received).then((x) => { if (live) { setP(x); setChosen(new Set(x.items.filter((i) => i.checked).map((i) => i.key))) } }).catch((e) => live && setErr(e instanceof Error ? e.message : 'This content could not be read.')); return () => { live = false } }, [received])
  if (err) return <div role="alert" className="rounded-2xl bg-bad/10 p-4 text-[14px] text-bad">{err} Nothing was saved.<div className="mt-3"><Button onClick={onDone}>Close</Button></div></div>
  if (!p) return <div className="grid place-items-center py-16"><Spinner label="Checking what arrived…" /></div>
  if (out) return (
    <div className="text-center"><span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-good text-white"><Check /></span>
      <h3 className="m-h2">{out.saved ? `Saved ${out.saved} ${LABEL[p.kind]}` : 'Nothing was saved'}</h3>
      <p className="m-meta mt-1">{[out.skipped ? `${out.skipped} skipped` : '', out.unavailable ? `${out.unavailable} shown as unavailable` : ''].filter(Boolean).join(' · ')}</p>
      {out.notes.map((n) => <p key={n} className="m-meta mt-1">{n}</p>)}<div className="mt-4"><Button variant="primary" onClick={onDone}>Done</Button></div></div>
  )
  const allSaved = p.kind === 'files' && p.items.length > 0 && p.items.every((i) => i.saved)
  if (allSaved) return (
    <div className="text-center"><span className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-good text-white"><Check /></span>
      <h3 className="m-h2">Saved to your device</h3>
      <ul className="mx-auto mt-2 max-w-xs space-y-0.5 text-left text-[13px]">{p.items.map((i) => <li key={i.key} className="flex justify-between gap-3"><span className="truncate">{i.saved}</span><span className="shrink-0 text-muted">{i.detail}</span></li>)}</ul>
      <p className="m-meta mt-2">Every file was checked against its hash before the browser finished writing it.</p><div className="mt-4"><Button variant="primary" onClick={onDone}>Done</Button></div></div>
  )
  const save = async () => { setBusy(true); try { setOut(await commit(p, received, chosen, received.from.name)) } catch (e) { setErr(e instanceof Error ? e.message : 'Saving failed.') } finally { setBusy(false) } }
  const toggle = (k: string) => setChosen((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
  const download = (i: number) => { const f = p.files[i]; const url = URL.createObjectURL(new Blob([f.blob], { type: 'application/octet-stream' })); const a = document.createElement('a'); a.href = url; a.download = f.meta.name; a.rel = 'noopener'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000) }
  return (
    <div>
      <p className="m-label">From {received.from.name} · verified</p>
      <h3 className="m-h2 mb-1">{p.title}</h3>
      <p className="m-meta mb-3">Choose what to keep. Nothing is added until you press Save, and nothing you already have is changed.</p>
      <ul className="max-h-[42vh] space-y-1 overflow-y-auto pr-1">
        {p.items.map((it, i) => (
          <li key={it.key}><label className={cx('flex cursor-pointer items-start gap-3 rounded-2xl border px-3.5 py-2.5', chosen.has(it.key) ? 'border-gold bg-gold/10' : 'border-line')}>
            <input type="checkbox" disabled={!!it.saved} checked={chosen.has(it.key)} onChange={() => toggle(it.key)} className="mt-1 h-4 w-4 accent-[var(--accent)]" />
            <span className="min-w-0 flex-1"><span className="m-row-title block break-words">{it.label}</span>{it.detail && <span className="m-meta block break-words">{it.detail}</span>}
              {it.note && <span className={cx('m-meta block', it.status === 'unavailable' ? 'text-warn' : '')}>{it.note}</span>}
              {p.kind === 'files' && SAFE_IMAGE.test(p.files[i].meta.mime) && <ImagePreview blob={p.files[i].blob} mime={p.files[i].meta.mime} />}</span>
            {p.kind === 'files' && !it.saved && <span className="flex shrink-0 flex-col gap-1"><Button size="sm" onClick={(e) => { e.preventDefault(); download(i) }} icon={<Download size={13} />}>Download</Button>
              {/^audio\//.test(p.files[i].meta.mime) && <Button size="sm" onClick={(e) => { e.preventDefault(); void lib.importLocalFile(new File([p.files[i].blob], p.files[i].meta.name, { type: p.files[i].meta.mime })).then((r) => setErr(r.ok ? '' : r.error)) }} icon={<Music2 size={13} />}>To Music</Button>}</span>}
          </label></li>))}
      </ul>
      <div className="mt-4 flex gap-2"><Button variant="primary" disabled={busy || !chosen.size} onClick={() => void save()}>{p.kind === 'files' ? 'Keep in Hobbay' : 'Save selected'}</Button><Button variant="ghost" onClick={onDone}>Discard</Button></div>
    </div>
  )
}
function ImagePreview({ blob, mime }: { blob: Blob; mime: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => { const u = URL.createObjectURL(new Blob([blob], { type: mime })); setUrl(u); return () => URL.revokeObjectURL(u) }, [blob, mime])
  return url ? <img src={url} alt="" className="mt-2 max-h-40 rounded-xl" /> : null
}
