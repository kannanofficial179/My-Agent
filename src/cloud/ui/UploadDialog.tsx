import { useEffect, useState } from 'react'
import { Cloud } from 'lucide-react'
import { Button, Modal } from '@/components/ui'
import { ALLOWANCE, bytes, inspect, plural, trail } from '../logic'
import { checkService, useCloudLibrary } from '../store'
import { addUploads } from '../uploads'

/** The one door into My Cloud: what will be sent, where it goes, and whether it fits. Nothing is sent before the button is pressed. */
export function UploadDialog({ files, folderId, albumId, onClose, onStart }: { files: File[]; folderId?: string | null; albumId?: string | null; onClose: () => void; /** The uploads' ids, in the order of `files`. */ onStart?: (ids: string[]) => void }) {
  const lib = useCloudLibrary(), [to, setTo] = useState(albumId ? `album:${albumId}` : folderId ? `folder:${folderId}` : ''), [error, setError] = useState(''), [asking, setAsking] = useState(true)
  // asked each time, so an upload that can't work is never started, and one that works again isn't held back
  const ask = () => { setAsking(true); void checkService().finally(() => setAsking(false)) }
  useEffect(ask, [])
  const looked = files.map((f) => ({ f, r: inspect(f) })), good = looked.filter((x) => !('error' in x.r)), bad = looked.filter((x) => 'error' in x.r)
  const size = good.reduce((n, x) => n + x.f.size, 0), used = lib.files.reduce((n, f) => n + f.size, 0), free = Math.max(0, ALLOWANCE - used), ready = lib.status === 'ready', closed = lib.service === 'missing' || lib.service === 'blocked', fits = !ready || size <= free
  const folders = lib.folders.filter((f) => f.kind === 'folder'), albums = lib.folders.filter((f) => f.kind === 'album')
  const go = () => { const [kind, id] = to.split(':'); try { const ids = addUploads(files, { folderId: kind === 'folder' ? id : null, albumId: kind === 'album' ? id : null }); onStart?.(ids); onClose() } catch (e) { setError((e as Error).message) } }
  return (
    <Modal open onClose={onClose} title="Upload to My Cloud">
      <ul className="max-h-44 divide-y divide-line overflow-auto text-[13.5px]">{looked.slice(0, 50).map(({ f, r }, i) => <li key={i} className="flex items-baseline gap-3 py-2"><span className="min-w-0 flex-1 truncate">{f.name}</span><span className={'error' in r ? 'max-w-[60%] text-right text-[12.5px] text-bad' : 'shrink-0 text-[12.5px] tabular-nums text-muted'}>{'error' in r ? r.error : bytes(f.size)}</span></li>)}</ul>
      {files.length > 50 && <p className="pt-2 text-[12.5px] text-muted">and {files.length - 50} more</p>}
      <label className="mt-4 block text-[13px] text-muted">Where to put {good.length === 1 ? 'it' : 'them'}<select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Destination in My Cloud" className="mt-1.5 h-11 w-full rounded-xl border border-line bg-surface-2 px-3 text-[14px] text-ink outline-none focus:border-accent"><option value="">My Cloud</option>{folders.length > 0 && <optgroup label="Folders">{folders.map((f) => <option key={f.id} value={`folder:${f.id}`}>{trail(lib.folders, f.id).map((x) => x.name).join(' / ')}</option>)}</optgroup>}{albums.length > 0 && <optgroup label="Albums">{albums.map((a) => <option key={a.id} value={`album:${a.id}`}>{a.name}</option>)}</optgroup>}</select></label>
      <p className="mt-3 text-[13px] text-muted">The files on your device stay exactly as they are.{ready && good.length > 0 && fits && ` After this, ${bytes(used + size)} / ${bytes(ALLOWANCE)} of My Cloud is used.`}</p>
      {!fits && <p role="alert" className="mt-2 text-[13px] text-bad">Not enough space: this needs {bytes(size)} and {bytes(free)} of your {bytes(ALLOWANCE)} is free.</p>}
      {closed && <div role="alert" className="mt-3 flex items-center gap-3 rounded-xl bg-bad/10 px-3.5 py-2.5 text-[13px] text-bad"><p className="flex-1">My Cloud isn’t switched on yet, so nothing can be uploaded. You can still look at your files in Local Media.</p><Button size="sm" disabled={asking} onClick={ask}>{asking ? 'Checking…' : 'Check again'}</Button></div>}
      {error && <p role="alert" className="mt-2 text-[13px] text-bad">{error}</p>}
      <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" icon={<Cloud size={16} />} disabled={!good.length || !fits || closed || (asking && lib.service === 'unknown')} onClick={go}>{good.length > 1 ? `Upload ${plural(good.length, 'file')} to Cloud` : 'Upload to Cloud'}</Button></div>
      {bad.length > 0 && good.length > 0 && <p className="mt-3 text-right text-[12.5px] text-muted">{plural(bad.length, 'file')} will be left out.</p>}
    </Modal>
  )
}
