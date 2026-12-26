import { cx } from '@/components/ui'
import { bytes, clock, formatOf, trail } from '../logic'
import { isLocal } from '../local'
import { useCloud } from '../store'
import type { CloudFile } from '../types'

const day = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export function Facts({ f, dark }: { f: CloudFile; dark?: boolean }) {
  const folders = useCloud((s) => s.folders), path = trail(folders, f.folderId), albums = folders.filter((x) => f.albumIds.includes(x.id))
  const rows: [string, string][] = [
    ['Name', f.name], ['Kept', isLocal(f) ? 'On this device' : 'In My Cloud'], ['Type', `${formatOf(f)} ${f.kind === 'file' ? 'file' : f.kind}`], ['Size', `${bytes(f.size)} (${f.size.toLocaleString()} bytes)`],
    ...(f.width && f.height ? [['Dimensions', `${f.width} × ${f.height}`] as [string, string]] : []), ...(f.duration ? [['Length', clock(f.duration)] as [string, string]] : []),
    ...(isLocal(f) ? [] : [['Uploaded', day(f.uploadedAt)] as [string, string]]), ...(f.modifiedAt ? [['File date', day(f.modifiedAt)] as [string, string]] : []), ...(isLocal(f) ? [] : [['Last changed', day(f.updatedAt)] as [string, string]]), ...(f.viewedAt ? [['Last opened', day(f.viewedAt)] as [string, string]] : []),
    ...(isLocal(f) ? [] : [['Folder', path.length ? path.map((x) => x.name).join(' / ') : 'Not in a folder'] as [string, string]]), ...(albums.length ? [['Albums', albums.map((x) => x.name).join(', ')] as [string, string]] : []),
  ]
  return <dl className="space-y-3 text-[13.5px]">{rows.map(([k, v]) => <div key={k}><dt className={cx('text-[12px]', dark ? 'text-white/55' : 'text-muted')}>{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>
}
