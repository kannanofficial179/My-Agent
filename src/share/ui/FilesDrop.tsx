import { useEffect, useMemo, useRef, useState } from 'react'
import { File as FileIcon, FileText, Film, FileUp, Music2, X } from 'lucide-react'
import { cx } from '@/components/ui'
import { RISKY } from '../protocol'

const fmt = (n: number) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)} GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`)
const icon = (f: File) => (f.type.startsWith('video/') ? Film : f.type.startsWith('audio/') ? Music2 : /pdf|text|word|sheet|presentation/.test(f.type) ? FileText : FileIcon)

function Thumb({ file }: { file: File }) {
  const url = useMemo(() => (/^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(file.type) && file.size < 25_000_000 ? URL.createObjectURL(file) : ''), [file])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const Icon = icon(file)
  return url ? <img src={url} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" /> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent"><Icon size={18} /></span>
}

/** Drag files in or choose them. Nothing is read or uploaded here — the files stay on this device until a transfer is approved. */
export function FilesDrop({ files, onChange, maxBytes }: { files: File[]; onChange: (f: File[]) => void; maxBytes: number }) {
  const [over, setOver] = useState(false); const [note, setNote] = useState(''); const input = useRef<HTMLInputElement>(null)
  const total = files.reduce((n, f) => n + f.size, 0)
  const add = (list: FileList | File[]) => {
    setNote(''); const next = [...files]; const skipped: string[] = []
    for (const f of list) { if (RISKY.test(f.name)) { skipped.push(`“${f.name}” could run as a program`); continue } if (next.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified)) continue; next.push(f) }
    if (next.reduce((n, f) => n + f.size, 0) > maxBytes) return setNote(`That is more than ${fmt(maxBytes)}. Choose less, or raise the limit in Settings.`)
    if (skipped.length) setNote(`Not added: ${skipped.join('; ')}.`)
    onChange(next)
  }
  return (
    <div>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) add(e.dataTransfer.files) }}
        className={cx('rounded-[26px] border-2 border-dashed px-6 py-9 text-center transition', over ? 'border-gold bg-gold/15 scale-[1.01]' : 'border-gold/50 bg-surface-1 backdrop-blur')}>
        <FileUp size={28} className="mx-auto text-accent" />
        <p className="mt-2 text-[16px] font-semibold">Drop files here</p>
        <p className="m-meta">Documents, PDFs, photos, videos, audio — anything the browser can open.</p>
        <button type="button" onClick={() => input.current?.click()} className="mt-3 inline-flex h-10 items-center rounded-full bg-ink px-5 text-sm font-medium text-bg">Choose files…</button>
        <input ref={input} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Choose files" onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = '' }} />
      </div>
      {note && <p role="alert" className="mt-2 text-[13px] text-bad">{note}</p>}
      {files.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-baseline justify-between"><p className="m-row-title">{files.length} file{files.length === 1 ? '' : 's'}</p><p className="m-meta">Total {fmt(total)}</p></div>
          <ul className="max-h-[34vh] space-y-1.5 overflow-y-auto pr-1">{files.map((f, i) => (
            <li key={`${f.name}${f.size}${i}`} className="flex items-center gap-3 rounded-2xl bg-surface-1 px-2.5 py-2"><Thumb file={f} /><span className="min-w-0 flex-1"><span className="m-row-title block truncate">{f.name}</span><span className="m-meta block">{f.type || 'file'} · {fmt(f.size)}</span></span>
              <button aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, k) => k !== i))} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"><X size={15} /></button></li>))}</ul>
        </div>
      )}
    </div>
  )
}
