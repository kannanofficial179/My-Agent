import { useEffect, useRef, useState } from 'react'
import { Cloud, HardDriveDownload } from 'lucide-react'
import type { Video } from '@/db/types'
import { Button, Modal, cx } from '@/components/ui'
import { useApp } from '@/store/app'
import { useAuth } from '@/lib/auth'
import { ALLOWANCE, bytes, usageOf } from '@/cloud/logic'
import { useCloud } from '@/cloud/store'
import { explain } from '@/cloud/fb'
import { downloadVideo, onWifi } from '../downloads'
import { chooseAgain, saveToCloud } from '../library'
import { LARGE, space, SPARE, type Space } from '../offline'
import { canDownload, canUpload, cloudFile, isYouTube, NOT_SUPPORTED, pickedFile } from '../source'
import { useCopy } from './bits'

const tell = (title: string, body?: string, kind: 'success' | 'warn' = 'success') => useApp.getState().notify({ title, body, kind })
/** What every Download button does: straight to this device in the background when the person chose that in Settings, otherwise the question where to. */
export function startSave(v: Video, ask: () => void) {
  if (useApp.getState().settings.streamDest !== 'device' || !canDownload(v).ok) { ask(); return }
  void downloadVideo(v).then((r) => (r.ok ? tell('Download started', `“${v.title}” is being saved to this device. You can carry on; see Downloads for its progress.`) : tell('Not downloaded', r.error, 'warn')))
}
export const sizeOf = (v: Video) => pickedFile(v.id)?.size ?? cloudFile(v)?.size ?? v.file?.size ?? 0

/** Picks the same file again, for a video whose file this visit doesn't have. */
export function PickAgain({ v, onDone, children = 'Choose the file again' }: { v: Video; onDone?: () => void; children?: string }) {
  const input = useRef<HTMLInputElement>(null), [error, setError] = useState('')
  return <><Button onClick={() => input.current?.click()}>{children}</Button><input ref={input} type="file" accept="video/*,.mkv" aria-label={`Choose ${v.file?.name ?? 'the file'} again`} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const no = chooseAgain(v, f); setError(no ?? ''); if (!no) onDone?.() }} />{error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}</>
}

/** Where to keep a video. The two places are separate, and nothing is copied or sent before the button is pressed. */
export function SaveTo({ v, onClose }: { v: Video; onClose: () => void }) {
  const copy = useCopy(v.id), user = useAuth((s) => s.user), cloud = useCloud(), wifiOnly = useApp((s) => s.settings.streamWifiOnly), want = useApp((s) => s.settings.streamDest)
  const [room, setRoom] = useState<Space | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [, redraw] = useState(0)
  useEffect(() => { void space().then(setRoom) }, [])
  const size = sizeOf(v), down = canDownload(v), up = canUpload(v, copy), stored = copy?.status === 'completed', free = room?.free == null ? null : Math.max(0, room.free - SPARE), used = usageOf(cloud.files).total
  const tight = !!size && free !== null && size > free, deviceNo = !down.ok ? down.why : stored ? 'Already on this device.' : tight ? `Not enough space: it needs ${bytes(size)} and the browser offers ${bytes(free!)}.` : ''
  const cloudNo = !up.ok ? up.why : size > ALLOWANCE - used ? `Not enough space in My Cloud: ${bytes(Math.max(0, ALLOWANCE - used))} is free.` : ''
  const [pick, setPick] = useState<'device' | 'cloud'>(want === 'cloud' ? 'cloud' : 'device'), place = (pick === 'device' ? deviceNo : cloudNo) ? ((pick === 'device' ? !cloudNo : !deviceNo) ? (pick === 'device' ? 'cloud' : 'device') : null) : pick
  const go = async () => {
    setBusy(true); setError('')
    try {
      if (place === 'device') { const r = await downloadVideo(v); if (!r.ok) { setError(r.error!); return } tell('Download started', `“${v.title}” is being saved to this device. See Downloads for its progress.`) }
      else { await saveToCloud(v); tell('Saving to My Cloud', `“${v.title}” is being sent to your private cloud. See Downloads for its progress.`) }
      onClose()
    } catch (e) { setError(explain(e)) } finally { setBusy(false) }
  }
  const box = (on: boolean) => cx('flex w-full items-start gap-3 rounded-xl border p-4 text-left transition', on ? 'border-ink bg-surface-2' : 'border-line hover:bg-surface-2', 'disabled:cursor-not-allowed disabled:opacity-55')
  if (isYouTube(v)) return <Modal open onClose={onClose} title="Save video"><p className="text-sm">{NOT_SUPPORTED}</p><p className="mt-2 text-sm text-muted">You can add it to My List and watch it online.</p></Modal>
  return (
    <Modal open onClose={onClose} title="Where should it be saved?">
      <p className="mb-4 line-clamp-2 text-sm text-muted">{v.title}{size ? ` · ${bytes(size)}` : ''}</p>
      <div role="radiogroup" aria-label="Where to save" className="space-y-2">
        <button role="radio" aria-checked={place === 'device'} disabled={!!deviceNo} onClick={() => setPick('device')} className={box(place === 'device')}><HardDriveDownload size={22} className="mt-0.5 shrink-0" /><span className="min-w-0"><span className="block text-[15px] font-medium">Download to Device</span><span data-testid="device-line" className="mt-0.5 block text-[13px] text-muted">{deviceNo || `Watch it here without the internet.${free !== null ? ` The browser offers up to ${bytes(free)}.` : ' This browser doesn’t say how much space is available.'}`}</span></span></button>
        <button role="radio" aria-checked={place === 'cloud'} disabled={!!cloudNo} onClick={() => setPick('cloud')} className={box(place === 'cloud')}><Cloud size={22} className="mt-0.5 shrink-0" /><span className="min-w-0"><span className="block text-[15px] font-medium">Save to My Cloud</span><span data-testid="cloud-line" className="mt-0.5 block text-[13px] text-muted">{cloudNo || `Private to your account, on all your devices.${user && cloud.status === 'ready' ? ` ${bytes(Math.max(0, ALLOWANCE - used))} of ${bytes(ALLOWANCE)} free.` : ''}`}</span></span></button>
      </div>
      {place === 'device' && <div className="mt-3 space-y-1 text-[13px] text-muted">
        {size > LARGE && <p className="text-warn">This is a large video ({bytes(size)}). It can take a while: keep Hobbay open until it is done.</p>}
        {room && !room.kept && <p>If this device runs very low on space, the browser may clear downloads. Keep your original file.</p>}
        {wifiOnly && !pickedFile(v.id) && <p>{onWifi() === null ? 'Wi‑Fi only is on, but this browser doesn’t say whether you’re on Wi‑Fi, so it can’t be held back.' : 'Wi‑Fi only is on: it waits while you’re on mobile data.'}</p>}
      </div>}
      {v.source === 'file' && !down.ok && !stored && <div className="mt-3"><PickAgain v={v} onDone={() => redraw((n) => n + 1)} /></div>}
      {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
      <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Not now</Button><Button variant="primary" disabled={!place || busy} onClick={() => void go()}>{busy ? 'Starting…' : place === 'cloud' ? 'Save to My Cloud' : 'Download'}</Button></div>
    </Modal>
  )
}
