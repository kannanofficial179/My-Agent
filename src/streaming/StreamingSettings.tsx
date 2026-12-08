import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card } from '@/components/ui'
import { useApp } from '@/store/app'
import { useAuth } from '@/lib/auth'
import { useNetwork } from '@/lib/network'
import { clearStreamingData, clearWatchHistory } from './library'
import { SaveKey } from '@/components/SaveKey'
import { stop } from './player'
import { clearRecent, getSearchKey, setSearchKey } from './search'

function Row({ label, desc, checked, onChange }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2.5">
      <span><span className="text-sm">{label}</span>{desc && <span className="block text-xs text-muted">{desc}</span>}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-[var(--accent)]" />
    </label>
  )
}

export function StreamingSettings() {
  const { settings: s, patchSettings, notify } = useApp(); const net = useNetwork((n) => n.status); const user = useAuth((a) => a.user)
  const [key, setKey] = useState(getSearchKey())
  const [ask, setAsk] = useState<'history' | 'all' | null>(null)
  return (
    <Card className="divide-y divide-line">
      <h2 className="pb-3 text-xl font-semibold">Streaming</h2>
      <p className="py-3 text-sm text-muted">Save video links, sort them into serials, movies and playlists, and carry on where you stopped. Videos play in YouTube’s own player and need the internet; nothing is downloaded.</p>
      <p className="py-3 text-sm">YouTube playback: {net === 'offline' ? 'unavailable while offline' : 'available'}<br /><span className="text-xs text-muted">{user ? 'Your video list, collections and history are backed up to your Google account with the rest of your data.' : 'Saved on this device. Sign in with Google (Profile & account) to back it up.'}</span></p>
      <Row label="Enable Streaming" desc="Adds Streaming under Music → Create & add." checked={s.streamingEnabled} onChange={(v) => { if (!v) stop(); void patchSettings({ streamingEnabled: v }) }} />
      <Row label="Keep watch history" desc="When off, nothing new is recorded." checked={s.watchHistoryOn} onChange={(v) => void patchSettings({ watchHistoryOn: v })} />
      <Row label="Show Continue Watching" checked={s.continueWatchingOn} onChange={(v) => void patchSettings({ continueWatchingOn: v })} />
      <Row label="Save playback position" desc="Needs watch history." checked={s.savePositionOn} onChange={(v) => void patchSettings({ savePositionOn: v })} />
      <div className="space-y-2 py-3">
        <label className="block text-sm">YouTube Data API key (for search)<input type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); setSearchKey(e.target.value) }} className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm" /></label>
        <p className="text-xs text-muted">Kept on this device; Save also stores it in your Google account. In Google Cloud Console: enable “YouTube Data API v3”, create an API key, then restrict it to that API and to this app’s web address.</p>
        <SaveKey name="youtube" />
        <Button onClick={() => { clearRecent(); notify({ title: 'Recent searches cleared', kind: 'success' }) }}>Clear recent searches</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-3">
        {ask ? <>
          <span className="text-sm">{ask === 'history' ? 'Clear all watch history?' : 'Delete all saved videos, collections and history?'}</span>
          <Button variant="danger" onClick={async () => { if (ask === 'history') await clearWatchHistory(); else { stop(); await clearStreamingData() } setAsk(null); notify({ title: 'Cleared', kind: 'success' }) }}>Yes</Button>
          <Button onClick={() => setAsk(null)}>Keep</Button>
        </> : <>
          <Button variant="danger" onClick={() => setAsk('history')}>Clear watch history…</Button>
          <Button variant="danger" onClick={() => setAsk('all')}>Clear streaming data…</Button>
          {s.streamingEnabled && <Link to="/streaming" className="ml-auto"><Button>Open Streaming</Button></Link>}
        </>}
      </div>
    </Card>
  )
}
