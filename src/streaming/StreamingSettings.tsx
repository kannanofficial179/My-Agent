import { useEffect, useState } from 'react'
import { Clapperboard, Database, HardDriveDownload, KeyRound } from 'lucide-react'
import { useApp } from '@/store/app'
import { useAuth } from '@/lib/auth'
import { useNetwork } from '@/lib/network'
import { clearStreamingData, clearWatchHistory, listCollections, listHistory, listVideos } from './library'
import { SaveKey } from '@/components/SaveKey'
import { stop } from './player'
import { clearRecent, getSearchKey, setSearchKey } from './search'
import { bytes } from '@/cloud/logic'
import { loadOffline, onWifi, useOffline } from './downloads'
import { space, type Space } from './offline'
import { mine } from './source'
import { Action, Actions, Confirm, NavRow, Row, Section, Select, Status, Toggle, fieldClass } from '@/settings/kit'
import { saveSettings } from '@/settings/save'

export function StreamingSettings() {
  const s = useApp((x) => x.settings); const notify = useApp((x) => x.notify)
  const net = useNetwork((n) => n.status); const user = useAuth((a) => a.user)
  const [key, setKey] = useState(getSearchKey())
  const [ask, setAsk] = useState<'history' | 'all' | null>(null)
  const [count, setCount] = useState<{ videos: number; collections: number; history: number } | null>(null)
  const [version, setVersion] = useState(0)
  const copies = useOffline((o) => o.list).filter(mine), [room, setRoom] = useState<Space | null>(null), kept = copies.reduce((x, r) => x + r.got, 0)
  useEffect(() => { void loadOffline().catch(() => undefined); void space().then(setRoom) }, [])
  useEffect(() => {
    let live = true
    void Promise.all([listVideos(), listCollections(), listHistory()]).then(([v, c, h]) => { if (live) setCount({ videos: v.length, collections: c.length, history: h.length }) }).catch(() => { if (live) setCount(null) })
    return () => { live = false }
  }, [version])
  const n = (value: number | undefined, one: string) => (value === undefined ? `your ${one}s` : `${value} ${one}${value === 1 ? '' : 's'}`)
  return (
    <>
      <Section title="Streaming" icon={Clapperboard} description="Save video links, sort them into serials, movies and playlists, and carry on where you stopped."
        footer="YouTube videos play in YouTube’s own player, need the internet and can’t be downloaded. Your own videos can be kept on this device or in My Cloud. Turning Streaming off keeps everything you saved.">
        <Toggle label="Enable Streaming" desc="Adds Streaming under Music → Create & add." checked={s.streamingEnabled} onChange={(v) => { if (!v) stop(); void saveSettings({ streamingEnabled: v }) }} />
        <Row label="YouTube playback" desc={user ? 'Your video list, collections and history are backed up to your Google account.' : 'Saved on this device. Sign in with Google (Profile & account) to back it up.'}>
          <Status tone={net === 'offline' ? 'warn' : 'good'}>{net === 'offline' ? 'Unavailable offline' : 'Available'}</Status>
        </Row>
        <Toggle label="Keep watch history" desc="When off, nothing new is recorded." checked={s.watchHistoryOn} onChange={(watchHistoryOn) => void saveSettings({ watchHistoryOn })} />
        <Toggle label="Show Continue Watching" checked={s.continueWatchingOn} onChange={(continueWatchingOn) => void saveSettings({ continueWatchingOn })} />
        <Toggle label="Save playback position" desc="Needs watch history." checked={s.savePositionOn} onChange={(savePositionOn) => void saveSettings({ savePositionOn })} />
        <Toggle label="Keep finished videos in Continue Watching" checked={s.streamKeepDone} onChange={(streamKeepDone) => void saveSettings({ streamKeepDone })} />
        <Toggle label="Carry on across devices" desc="Keeps your place in My Cloud videos with your account." checked={s.streamSync} onChange={(streamSync) => void saveSettings({ streamSync })} />
        {s.streamingEnabled && <NavRow to="/streaming" icon={Clapperboard} label="Open Streaming" />}
      </Section>

      <Section title="Downloads" icon={HardDriveDownload} footer="Finished downloads are only ever deleted by you, one at a time or with the buttons that say so.">
        <Select label="Where Download saves" value={s.streamDest} options={[{ value: 'ask', label: 'Ask each time' }, { value: 'device', label: 'This device' }, { value: 'cloud', label: 'My Cloud' }]} onChange={(streamDest) => void saveSettings({ streamDest })} desc="Sending to My Cloud is always confirmed first." />
        <Toggle label="Download on Wi‑Fi only" desc={onWifi() === null ? 'This browser doesn’t say whether you’re on Wi‑Fi or mobile data, so it can’t hold downloads back here.' : 'Waits while you’re on mobile data.'} checked={s.streamWifiOnly} onChange={(streamWifiOnly) => void saveSettings({ streamWifiOnly })} />
        <Row label="Download quality" desc="Your videos are saved exactly as they are. A file has one quality, so there is nothing to choose." />
        <Row label="Space used by downloads" desc={`${bytes(kept)}${room?.free != null ? ` · the browser offers up to ${bytes(room.free)} more` : ' · this browser doesn’t say how much is left'}${room?.kept ? ' · the browser won’t clear it by itself' : ''}`} />
        <Toggle label="Tidy up after failed downloads" desc="A week after a download was cancelled or failed, its leftovers are cleared. Finished and paused ones are never touched." checked={s.streamTidy} onChange={(streamTidy) => void saveSettings({ streamTidy })} />
        {s.streamingEnabled && <NavRow to="/streaming?tab=downloads" icon={HardDriveDownload} label="Manage downloads" />}
      </Section>

      <Section title="YouTube search key" icon={KeyRound} footer="In Google Cloud Console: enable “YouTube Data API v3”, create an API key, then restrict it to that API and to this app’s web address.">
        <div className="space-y-3 py-3">
          <label className="block text-[14px] font-medium">YouTube Data API key (for search)<input type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); setSearchKey(e.target.value) }} className={`${fieldClass} mt-1.5 font-normal`} /></label>
          <p className="text-[12.5px] text-muted">Kept on this device; Save also stores it in your Google account.</p>
          <SaveKey name="youtube" />
        </div>
      </Section>

      <Section title="Streaming data" icon={Database}>
        <Row label="Saved on this device" desc={count ? `${n(count.videos, 'video')}, ${n(count.collections, 'collection')}, ${n(count.history, 'history entry').replace('entrys', 'entries')}` : 'Reading…'} />
        <Actions>
          <Action onRun={() => { clearRecent(); notify({ title: 'Recent searches cleared', kind: 'success' }) }}>Clear recent searches</Action>
          <Action variant="danger" disabled={count?.history === 0} onRun={() => setAsk('history')}>Clear watch history…</Action>
          <Action variant="danger" disabled={count?.videos === 0 && count.collections === 0 && count.history === 0} onRun={() => setAsk('all')}>Clear streaming data…</Action>
        </Actions>
      </Section>

      <Confirm open={!!ask} title={ask === 'history' ? 'Clear watch history?' : 'Delete all streaming data?'} confirmLabel={ask === 'history' ? 'Clear history' : 'Delete everything'} onClose={() => setAsk(null)}
        onConfirm={async () => {
          if (ask === 'history') await clearWatchHistory(); else { stop(); await clearStreamingData() }
          setVersion((v) => v + 1); notify({ title: 'Cleared', kind: 'success' })
        }}>
        {ask === 'history' ? `Removes ${n(count?.history, 'history entry').replace('entrys', 'entries')}, including where you stopped. Saved videos, collections and downloads stay.`
          : `Removes ${n(count?.videos, 'video')}, ${n(count?.collections, 'collection')} and all watch history from this device. ${copies.length ? 'Downloaded copies stay on this device; delete them under Downloads. ' : ''}Export a backup first (Settings → Your data) if you might want them back.`}
      </Confirm>
    </>
  )
}
