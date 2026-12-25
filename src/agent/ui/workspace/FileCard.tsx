import { useEffect, useState } from 'react'
import { colourOf } from '@/files/create/colour'
import { createPortal } from 'react-dom'
import { AlertTriangle, Download, Eye, FileImage, FileSpreadsheet, FileText, Loader2, Presentation, RotateCcw, Share2, X } from 'lucide-react'
import { Button, Modal, cx } from '@/components/ui'
import { bytes as size } from '@/lib/storageUsage'
import { asMarkdown, FORMAT_NAME, formatsFor, fileName, render } from '@/files/create'
import { blobOf, getFile } from '@/files/storage'
import { retryRead, useFiles } from '@/files/store'
import { restore } from '@/files/work'
import type { ChatFile, Format } from '@/files/types'
import { fromFiles } from '@/share/serialize'
import { useShareAction } from '@/share/ui/ShareButton'
import { useApp } from '@/store/app'
import { useChat } from '../chatStore'
import { Markdown } from './Markdown'

export function saveBlob(blob: Blob, name: string) { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30_000) }
export const KindIcon = ({ kind, size: s = 18 }: { kind: ChatFile['kind']; size?: number }) => { const I = kind === 'image' ? FileImage : kind === 'xlsx' || kind === 'csv' ? FileSpreadsheet : kind === 'pptx' ? Presentation : FileText; return <I size={s} aria-hidden /> }
export function useBlobUrl(f?: ChatFile) { const [url, setUrl] = useState(''); const hash = f?.kind === 'image' ? f.hash : ''; useEffect(() => { if (!hash) return; let u = ''; let on = true; void blobOf({ hash }).then((b) => { if (b && on) { u = URL.createObjectURL(b); setUrl(u) } }); return () => { on = false; if (u) URL.revokeObjectURL(u); setUrl('') } }, [hash]); return url }
/** A file by id: from the open chat, or from an earlier one. Null once it is known to be gone. */
export function useFile(id: string): ChatFile | null | undefined { const here = useFiles((s) => s.files.find((f) => f.id === id)); const [away, setAway] = useState<ChatFile | null | undefined>(); useEffect(() => { if (here) return; let on = true; void getFile(id).then((f) => { if (on) setAway(f ?? null) }); return () => { on = false } }, [id, here]); return here ?? away }

const part = (f: ChatFile) => { const c = f.content; return c ? [c.pages && f.kind !== 'pptx' ? `${c.pages} page${c.pages === 1 ? '' : 's'}` : c.pages ? `${c.pages} slide${c.pages === 1 ? '' : 's'}` : '', c.sheets ? `${c.sheets.reduce((n, s) => n + s.rows.length, 0)} rows` : '', c.ocr ? 'text read from the picture' : ''].filter(Boolean).join(', ') : '' }
/** A file someone added: in the composer (with a remove button) and in the message it was sent with. */
export function FileChip({ f, onRemove, onOpen }: { f: ChatFile; onRemove?: () => void; onOpen?: () => void }) {
  const p = useFiles((s) => s.progress[f.id]); const url = useBlobUrl(f); const failed = f.status === 'failed'; const reading = f.status === 'reading'
  const line = failed ? f.error! : reading ? `Reading… ${Math.floor((p ?? 0) * 100)}% of 100%` : [size(f.size), part(f)].filter(Boolean).join(' · ')
  return (
    <div data-testid="file-chip" data-status={f.status} className={cx('relative flex w-[min(260px,100%)] items-center gap-2.5 overflow-hidden rounded-2xl border bg-surface p-2 text-left text-ink', failed ? 'border-[#c4808f]/50' : 'border-line')}>
      <button type="button" disabled={!onOpen || failed || reading} onClick={onOpen} aria-label={`Preview ${f.name}`} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <span className={cx('grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl', failed ? 'bg-[#c4808f]/12 text-[#b4506a]' : 'bg-surface-2 text-accent')}>{failed ? <AlertTriangle size={17} aria-hidden /> : url ? <img src={url} alt="" className="h-full w-full object-cover" /> : reading ? <Loader2 size={17} className="motion-safe:animate-spin" aria-hidden /> : <KindIcon kind={f.kind} />}</span>
        <span className="min-w-0"><span className="block truncate text-[13px] font-medium" title={f.name}>{f.name}</span><span className={cx('block text-[11.5px]', failed ? 'text-[#b4506a]' : 'truncate text-muted')} role={failed ? 'alert' : undefined}>{line}</span></span>
      </button>
      {failed && !!f.hash && <button type="button" onClick={() => void retryRead(f)} aria-label={`Try reading ${f.name} again`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2"><RotateCcw size={14} /></button>}
      {onRemove && <button type="button" onClick={onRemove} aria-label={`Remove ${f.name}`} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><X size={15} /></button>}
      {reading && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] origin-left bg-accent transition-transform" style={{ transform: `scaleX(${p ?? 0})` }} />}
    </div>
  )
}

export function Preview({ f, onClose }: { f: ChatFile; onClose: () => void }) {
  const url = useBlobUrl(f); const c = f.content
  // drawn on the page itself: inside the glass panel "full screen" would mean the panel
  return createPortal(
    <Modal open onClose={onClose} title={f.name} wide>
      <div data-testid="file-preview" className="max-h-[62dvh] overflow-y-auto pr-1 text-[14px] leading-relaxed">
        {url && <img src={url} alt={f.name} className="mx-auto mb-3 max-h-[46dvh] rounded-xl" />}
        {c?.warnings.map((w) => <p key={w} className="mb-2 rounded-xl bg-surface-2 p-2.5 text-[12.5px] text-muted">{w}</p>)}
        {f.spec ? <div className="made-colour" data-colour={colourOf(f.spec).id} style={{ '--made-tint': `#${colourOf(f.spec).tint}` } as React.CSSProperties}><Markdown text={asMarkdown(f.spec)} /></div> : c?.sheets ? c.sheets.map((s) => <section key={s.name} className="mb-4"><h3 className="mb-1.5 font-semibold">{s.name}</h3><div className="overflow-x-auto rounded-xl border border-line"><table className="w-full text-[12.5px]"><tbody>{s.rows.slice(0, 100).map((r, i) => <tr key={i} className="border-t border-line first:border-0"><th scope="row" className="bg-surface-2 px-2 py-1 text-right font-normal text-muted">{i + 1}</th>{r.map((v, j) => <td key={j} className={cx('whitespace-nowrap px-2.5 py-1', typeof v === 'number' && 'text-right tabular-nums')}>{v === null ? '' : typeof v === 'number' ? v.toLocaleString() : String(v)}</td>)}</tr>)}</tbody></table></div>{s.rows.length > 100 && <p className="mt-1 text-[12px] text-muted">The first 100 of {s.rows.length} rows are shown.</p>}</section>)
          : c?.blocks.slice(0, 400).map((b, i, a) => <div key={i} className={cx('flex gap-3', b.kind === 'heading' && 'pt-2 font-semibold')}><span className="w-24 shrink-0 text-[11.5px] font-normal text-muted">{a[i - 1]?.ref === b.ref ? '' : b.ref}</span><p className="min-w-0 flex-1 pb-1.5">{b.text}</p></div>)}
      </div>
    </Modal>, document.body,
  )
}

/** A document Bobo made: open, download in any format it can be saved in, go back to an earlier version. */
export function MadeCard({ id }: { id: string }) {
  const f = useFile(id); const [open, setOpen] = useState(false); const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const { enabled, share } = useShareAction()
  if (f === undefined) return null
  if (!f?.spec) return <div data-testid="made-card" className="rounded-2xl border border-line bg-surface-1 p-3 text-[12.5px] text-muted">This file isn’t on this device. Files stay on the device they were made on.</div>
  const run = async (name: string, work: () => Promise<void>) => { setBusy(name); setError(''); try { await work() } catch (e) { setError(`That didn’t work: ${e instanceof Error ? e.message : String(e)}`) } finally { setBusy('') } }
  const get = async (to: Format) => (to === f.format ? (await blobOf(f)) ?? render(f.spec!, to) : render(f.spec!, to))
  return (
    <div data-testid="made-card" data-version={f.version} className="w-full max-w-[460px] rounded-2xl border border-line bg-surface p-3">
      <div className="flex items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent"><KindIcon kind={f.kind} size={20} /></span>
        <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-semibold" title={f.name}>{f.name}</div><div className="text-[11.5px] text-muted">{FORMAT_NAME[f.format!]} · {size(f.size)} · Version {f.version}{f.final ? ' (final)' : ''}</div></div></div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Button size="sm" onClick={() => setOpen(true)} icon={<Eye size={14} />}>Preview</Button>
        <Button size="sm" disabled={!!busy} onClick={() => void run('get', async () => saveBlob(await get(f.format!), f.name))} icon={<Download size={14} />}>{busy === 'get' ? 'Preparing…' : 'Download'}</Button>
        <label className="relative text-[12.5px] text-muted"><span className="sr-only">Download as another format</span><select aria-label="Download as another format" value="" disabled={!!busy} onChange={(e) => { const to = e.target.value as Format; void run(to, async () => saveBlob(await get(to), fileName(f.spec!.title, to))) }} className="h-8 rounded-full border border-line bg-surface-1 px-2.5"><option value="">Other formats</option>{formatsFor(f.spec).filter((x) => x !== f.format).map((x) => <option key={x} value={x}>{FORMAT_NAME[x]}</option>)}</select></label>
        {(f.versions?.length ?? 0) > 1 && <label><span className="sr-only">Versions</span><select aria-label="Go back to a version" value="" disabled={!!busy} onChange={(e) => { const v = +e.target.value; void run('v', async () => { await restore(f.id, v); useApp.getState().notify({ title: `Went back to version ${v}`, kind: 'info' }) }) }} className="h-8 max-w-[130px] rounded-full border border-line bg-surface-1 px-2.5 text-[12.5px] text-muted"><option value="">Versions</option>{[...f.versions!].reverse().slice(1).map((v) => <option key={v.v} value={v.v}>{v.v}: {v.note.slice(0, 50)}</option>)}</select></label>}
        {enabled && <button type="button" aria-label={`Send ${f.name} to a nearby device`} title="Send to a nearby device" onClick={() => void run('share', async () => { const b = await get(f.format!); useChat.getState().setView('closed'); await share(() => fromFiles([new File([b], f.name, { type: f.mime })])) })} className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><Share2 size={14} /></button>}
      </div>
      {error && <p role="alert" className="mt-2 text-[12px] text-[#b4506a]">{error}</p>}
      {open && <Preview f={f} onClose={() => setOpen(false)} />}
    </div>
  )
}
export function SentFile({ id }: { id: string }) { const f = useFile(id); const [open, setOpen] = useState(false); if (f === undefined) return null; return f ? <><FileChip f={f} onOpen={() => setOpen(true)} />{open && <Preview f={f} onClose={() => setOpen(false)} />}</> : <div className="rounded-2xl border border-line px-3 py-2 text-[12px] text-muted">A file that isn’t on this device</div> }
