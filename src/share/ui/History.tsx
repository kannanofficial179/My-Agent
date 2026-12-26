import { useCallback, useEffect, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Trash2, RefreshCw } from 'lucide-react'
import { Badge, Button, Empty, Spinner } from '@/components/ui'
import { clearRecords, clearSharedFiles, deleteSharedFile, listRecords, listSharedFiles, removeRecord, type SharedFile, type ShareRecord } from '../history'
import { FAIL_TEXT } from '../protocol'

const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`)
const dur = (ms: number) => (ms < 1000 ? '<1 s' : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`)
const TONE = { verified: 'good', failed: 'bad', declined: 'warn', cancelled: 'muted' } as const

export function History({ onRetry }: { onRetry: (r: ShareRecord) => void }) {
  const [rows, setRows] = useState<ShareRecord[] | null>(null); const [files, setFiles] = useState<SharedFile[]>([])
  const load = useCallback(() => { void listRecords().then(setRows); void listSharedFiles().then(setFiles) }, [])
  useEffect(load, [load])
  if (!rows) return <div className="grid place-items-center py-16"><Spinner label="Loading…" /></div>
  return (
    <div>
      {rows.length === 0 ? <Empty title="Nothing shared yet">Transfers you send or receive will be listed here.</Empty> : (
        <>
          <div className="mb-2 flex justify-end"><Button size="sm" variant="ghost" onClick={() => void clearRecords().then(load)} icon={<Trash2 size={13} />}>Clear history</Button></div>
          <ul className="space-y-2">{rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface-1 p-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-accent">{r.dir === 'sent' ? <ArrowUpRight size={18} /> : <ArrowDownLeft size={18} />}</span>
              <div className="min-w-0 flex-1"><p className="m-row-title line-clamp-2 [overflow-wrap:anywhere]">{r.title}</p>
                <p className="m-meta [overflow-wrap:anywhere]">{r.dir === 'sent' ? 'To' : 'From'} {r.deviceName} · {r.kind} · {size(r.bytes)} · {dur(r.durationMs)} · {new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
                {r.code && <p className="m-meta text-bad">{FAIL_TEXT[r.code]}</p>}
              <div className="mt-1.5 flex flex-wrap items-center gap-2"><Badge tone={TONE[r.status]}>{r.status === 'verified' ? (r.dir === 'sent' ? 'Verified by receiver' : 'Verified') : r.status}</Badge>
                {r.dir === 'sent' && r.status !== 'verified' && r.retry && <Button size="sm" onClick={() => onRetry(r)} icon={<RefreshCw size={12} />}>Retry</Button>}</div></div>
              <button aria-label="Remove from history" onClick={() => void removeRecord(r.id).then(load)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:text-ink"><Trash2 size={14} /></button>
            </li>))}</ul>
        </>
      )}
      {files.length > 0 && (
        <section className="mt-8"><div className="mb-2 flex items-center justify-between"><h3 className="m-h2">Received files · {size(files.reduce((n, f) => n + f.size, 0))}</h3><Button size="sm" variant="ghost" onClick={() => void clearSharedFiles().then(load)} icon={<Trash2 size={13} />}>Delete all files</Button></div>
          <ul className="space-y-1">{files.map((f) => (
            <li key={f.id} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2"><span className="min-w-0 flex-1"><span className="m-row-title block truncate">{f.name}</span><span className="m-meta block">{size(f.size)} · from {f.from}</span></span>
              <Button size="sm" onClick={() => { const u = URL.createObjectURL(new Blob([f.blob], { type: 'application/octet-stream' })); const a = document.createElement('a'); a.href = u; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10_000) }}>Download</Button>
              <button aria-label={`Delete ${f.name}`} onClick={() => void deleteSharedFile(f.id).then(load)} className="grid h-8 w-8 place-items-center text-muted hover:text-bad"><Trash2 size={14} /></button></li>))}</ul>
          <p className="m-meta mt-2">Clearing history never deletes these files.</p></section>
      )}
    </div>
  )
}
