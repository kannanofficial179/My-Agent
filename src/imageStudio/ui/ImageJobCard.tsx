import { useEffect, useState } from 'react'
import { AlertCircle, Copy, Download, Pencil, RefreshCw, Share2, Sparkles, X } from 'lucide-react'
import { askConfirm } from '@/components/Dialogs'
import { useAuth } from '@/lib/auth'
import { getCreation, type Creation } from '../gallery'
import { cancelJob, rerun, useJobs } from '../jobs'
import { download, shareImage, slug } from './bits'

const RATIO: Record<string, string> = { '1:1': '1 / 1', '16:9': '16 / 9', '9:16': '9 / 16', '4:3': '4 / 3', '3:4': '3 / 4' }
const pill = 'inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-[12.5px] font-medium transition hover:bg-surface-3 active:scale-[.97] disabled:opacity-50'
const confirmPaid = (m: { label: string }, provider: string) => askConfirm(`Use ${provider}?`, { body: `${m.label} on your own ${provider} account may be billed by the provider. Hobbay doesn’t control that charge. Continue?`, yes: 'Use my account' })

function Picture({ c }: { c: Creation }) {
  const [url, setUrl] = useState(''); const [ready, setReady] = useState(false)
  useEffect(() => { const u = URL.createObjectURL(c.blob); setUrl(u); return () => URL.revokeObjectURL(u) }, [c.blob])
  return <img src={url} alt={c.prompt} width={c.width} height={c.height} onLoad={() => setReady(true)} style={{ aspectRatio: `${c.width} / ${c.height}` }}
    className={`block h-auto w-full object-cover transition-all duration-700 ease-out ${ready ? 'scale-100 opacity-100 blur-0' : 'scale-[1.03] opacity-0 blur-lg'}`} />
}

/** The image-creation card inside a Bobo message: placeholder while it runs, the real picture when it succeeds, the real error when it doesn't. */
export function ImageJobCard({ jobId }: { jobId: string }) {
  const uid = useAuth((a) => a.user?.uid ?? 'local'); const job = useJobs((s) => s.jobs[jobId]); const load = useJobs((s) => s.load)
  const [pics, setPics] = useState<Creation[]>([]); const [editing, setEditing] = useState(false); const [draft, setDraft] = useState(''); const [note, setNote] = useState('')
  useEffect(() => { void load(jobId) }, [jobId, load])
  const ids = job?.creationIds.join(',') ?? ''
  useEffect(() => { let live = true; void Promise.all((ids ? ids.split(',') : []).map((id) => getCreation(uid, id))).then((r) => { if (live) setPics(r.filter(Boolean) as Creation[]) }); return () => { live = false } }, [ids, uid])
  if (!job) return <div className="h-40 w-full max-w-[88%] animate-pulse rounded-2xl bg-surface-2" />
  const active = job.status === 'QUEUED' || job.status === 'PROCESSING'
  const again = (changes = {}, access?: 'free' | 'personal') => { setEditing(false); setNote(''); rerun(jobId, changes, { confirmPaid, ...(access ? { access } : {}) }) }
  const first = pics[0]
  return (
    <div data-testid="image-job" data-status={job.status} className="w-full max-w-[92%] overflow-hidden rounded-2xl border border-[#f1c9a5]/50 bg-gradient-to-br from-[#fffaf2]/95 to-[#fdeedd]/70 shadow-[0_10px_34px_-18px_rgba(200,120,60,.5)] dark:border-[#e9b98a]/20 dark:from-[#3a3027]/70 dark:to-[#2d241b]/60">
      <div className="flex items-center gap-2 px-3 pt-3 text-[13px] font-semibold"><Sparkles size={15} className="text-[#e48a4a]" />Image creation
        {active && <button type="button" onClick={() => cancelJob(jobId)} className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-medium text-muted hover:bg-black/5"><X size={13} />Cancel</button>}</div>

      {active && <div className="p-3">
        <div className="img-shimmer relative w-full overflow-hidden rounded-xl" style={{ aspectRatio: RATIO[job.req.ratio] ?? '1 / 1' }} aria-hidden />
        <p role="status" aria-live="polite" className="mt-2 text-[13px]">{job.statusText || 'Starting…'}</p>
        <p className="text-[11.5px] text-muted">The provider doesn’t report progress, so there is no percentage.</p>
      </div>}

      {job.status === 'COMPLETED' && <div className="p-3">
        <div className={`grid gap-2 ${pics.length > 1 ? 'grid-cols-2' : ''}`}>{pics.length ? pics.map((c) => <div key={c.id} className="overflow-hidden rounded-xl border border-line bg-surface-2"><Picture c={c} /></div>) : <div className="img-shimmer w-full rounded-xl" style={{ aspectRatio: `${job.width ?? 1} / ${job.height ?? 1}` }} />}</div>
        {editing ? <div className="mt-2"><textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} maxLength={1000} aria-label="Edit prompt" className="w-full rounded-xl border border-line bg-bg px-3 py-2 text-[13.5px]" />
          <div className="mt-1 flex gap-2"><button type="button" disabled={draft.trim().length < 3} onClick={() => again({ prompt: draft.trim() })} className={`${pill} !bg-[#e48a4a] !text-white`}>Generate</button><button type="button" onClick={() => setEditing(false)} className={pill}>Cancel</button></div></div>
          : <p className="mt-2 line-clamp-2 text-[12.5px] text-muted">{job.req.prompt}</p>}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" disabled={!first} onClick={() => first && download(first.blob, slug(job.req.prompt))} className={pill}><Download size={13} />Download</button>
          <button type="button" onClick={() => again({}, job.access)} className={pill}><RefreshCw size={13} />Regenerate</button>
          <button type="button" onClick={() => { setDraft(job.req.prompt); setEditing(true) }} className={pill}><Pencil size={13} />Edit prompt</button>
          <button type="button" disabled={!first} onClick={async () => { if (!first) return; const r = await shareImage(first.blob, 'Made with Hobbay'); setNote(r === 'unsupported' ? 'Sharing files isn’t available on this device. Use Download.' : '') }} className={pill}><Share2 size={13} />Share</button>
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(job.req.prompt); setNote('Prompt copied.') }} className={pill}><Copy size={13} />Copy prompt</button>
        </div>
        <p className="mt-2 text-[11.5px] text-muted">{job.model} · {job.width}×{job.height} · {job.access === 'free' ? `${job.charged ?? 0} free image${job.charged === 1 ? '' : 's'} used${job.remaining !== undefined ? `, ${job.remaining} left today` : ''}` : 'made with your own API'} · saved to My Creations</p>
        {job.partial && <p className="mt-1 text-[12px] text-warn">{job.partial}</p>}{note && <p role="status" className="mt-1 text-[12px] text-muted">{note}</p>}
      </div>}

      {(job.status === 'FAILED' || job.status === 'CANCELLED') && <div className="p-3">
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-bad/30 bg-bad/5 p-3 text-[13px]"><AlertCircle size={16} className="mt-0.5 shrink-0 text-bad" />
          <div><p className="font-medium">{job.status === 'CANCELLED' ? 'Cancelled. No picture was made.' : job.error?.message ?? 'Image generation failed.'}</p>
            {job.status === 'FAILED' && <p className="mt-0.5 text-[12px] text-muted">{job.error?.charged ? `${job.error.charged} free image${job.error.charged === 1 ? '' : 's'} counted.` : 'Nothing was counted against your free images.'}</p>}</div></div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {job.needsChoice && job.personalReady ? <button type="button" onClick={() => again({}, 'personal')} className={`${pill} !bg-[#e48a4a] !text-white`}>Use my personal API</button>
            : job.error?.code !== 'invalid-key' && job.error?.code !== 'quota-exhausted' && <button type="button" onClick={() => again()} className={pill}><RefreshCw size={13} />Retry</button>}
          <button type="button" onClick={() => { setDraft(job.req.prompt); setEditing(true) }} className={pill}><Pencil size={13} />Edit prompt</button>
        </div>
        {editing && <div className="mt-2"><textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} maxLength={1000} aria-label="Edit prompt" className="w-full rounded-xl border border-line bg-bg px-3 py-2 text-[13.5px]" /><button type="button" disabled={draft.trim().length < 3} onClick={() => again({ prompt: draft.trim() })} className={`${pill} mt-1 !bg-[#e48a4a] !text-white`}>Generate</button></div>}
      </div>}
    </div>
  )
}
