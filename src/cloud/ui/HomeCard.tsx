import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cloud, Upload } from 'lucide-react'
import { Card } from '@/components/ui'
import { useAuth } from '@/lib/auth'
import { firebaseConfigured } from '@/lib/firebase'
import { fs } from '../fb'
import { ALLOWANCE, bytes, percent, plural } from '../logic'
import { toFile } from '../store'
import type { CloudFile } from '../types'
import { active, useUploads } from '../uploads'
import { Thumb } from './bits'
import { share } from './Transfers'

interface Sum { uid: string; files: CloudFile[]; size: number; count: number }
/** Home needs only the newest few files and a total the database adds up itself, not the whole library. */
function useSummary() {
  const uid = useAuth((s) => s.user?.uid), [sum, setSum] = useState<Sum | null>(null), [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!uid) return
    let on = true, off = () => {}
    void fs().then((m) => {
      if (!on) return
      const all = m.collection(m.db, 'users', uid, 'cloudFiles')
      off = m.onSnapshot(m.query(all, m.orderBy('uploadedAt', 'desc'), m.limit(12)), (s) => {
        const files = s.docs.map(toFile).filter((f) => !f.trashedAt && f.ownerUid === uid).slice(0, 6)
        void m.getAggregateFromServer(all, { size: m.sum('size'), count: m.count() }).then((r) => { if (on) setSum({ uid, files, ...r.data() }) }, () => { if (on) setFailed(true) })
      }, () => { if (on) setFailed(true) })
    }, () => { if (on) setFailed(true) })
    return () => { on = false; off() }
  }, [uid])
  // never the numbers of whoever was signed in before
  return { uid, sum: sum?.uid === uid ? sum : null, failed }
}

export function CloudCard() {
  const { uid, sum, failed } = useSummary(), ups = useUploads((s) => s.list).filter(active)
  if (!firebaseConfigured || !uid) return null
  const all = ups.reduce((n, u) => n + u.size, 0), p = share(ups.reduce((n, u) => n + u.sent, 0), all)
  return (
    <Card className="p-4" data-testid="cloud-card">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-2 text-[14px] font-semibold tracking-tight"><span className="tint t-remind grid h-7 w-7 shrink-0 place-items-center rounded-lg"><Cloud size={15} strokeWidth={1.9} /></span>Cloud{sum && sum.count > 0 && <span className="truncate text-[12.5px] font-normal tabular-nums text-muted">{bytes(sum.size)} / {bytes(ALLOWANCE)} · {percent(sum.size)} used</span>}</h3>
        <Link to="/cloud" className="shrink-0 text-[12.5px] font-medium text-accent hover:underline">Open Cloud</Link>
      </div>
      {ups.length > 0 && <Link to="/cloud?v=activity" className="mb-3 block"><div className="mb-1 flex justify-between text-[12.5px] tabular-nums text-muted"><span>Uploading {plural(ups.length, 'file')}</span><span>{p}%</span></div><div className="h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-gold transition-[width] duration-300" style={{ width: `${p}%` }} /></div></Link>}
      {!sum && !failed ? <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="cloud-skeleton aspect-square rounded-xl max-sm:[&:nth-child(n+4)]:hidden" />)}</div>
        : sum?.files.length ? <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">{sum.files.map((f) => <li key={f.id} className="min-w-0"><Link to={`/cloud?open=${f.id}`} aria-label={`${f.kind === 'video' ? 'Play' : 'Open'} ${f.name}`} title={f.name}><Thumb f={f} className="aspect-square w-full rounded-xl transition hover:opacity-90" /></Link></li>)}</ul>
        : <Link to="/cloud" className="flex items-center gap-3 rounded-xl bg-surface-2/60 px-3 py-3 text-[13px] text-muted hover:text-ink"><Upload size={16} />{failed ? 'Your library couldn’t be read just now. Open Cloud to try again.' : 'Upload photos and videos once, and open them on any device you sign in on.'}</Link>}
    </Card>
  )
}
