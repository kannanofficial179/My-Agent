import { useEffect, useState } from 'react'
import { Clapperboard, Database, KeyRound } from 'lucide-react'
import { useApp } from '@/store/app'
import { useAuth } from '@/lib/auth'
import { useNetwork } from '@/lib/network'
import { clearStreamingData, clearWatchHistory, listCollections, listHistory, listVideos } from './library'
import { SaveKey } from '@/components/SaveKey'
import { stop } from './player'
import { clearRecent, getSearchKey, setSearchKey } from './search'
import { Action, Actions, Confirm, NavRow, Row, Section, Status, Toggle, fieldClass } from '@/settings/kit'
import { saveSettings } from '@/settings/save'

export function StreamingSettings() {
  const s = useApp((x) => x.settings); const notify = useApp((x) => x.notify)
  const net = useNetwork((n) => n.status); const user = useAuth((a) => a.user)
  const [key, setKey] = useState(getSearchKey())
  const [ask, setAsk] = useState<'history' | 'all' | null>(null)
  const [count, setCount] = useState<{ videos: number; collections: number; history: number } | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let live = true
    void Promise.all([listVideos(), listCollections(), listHistory()]).then(([v, c, h]) => { if (live) setCount({ videos: v.length, collections: c.length, history: h.length }) }).catch(() => { if (live) setCount(null) })
    return () => { live = false }
  }, [version])
  const n = (value: number | undefined, one: string) => (value === undefined ? `your ${one}s` : `${value} ${one}${value === 1 ? '' : 's'}`)
  return (
    <>
      <Section title="Streaming" icon={Clapperboard} description="Save video links, sort them into serials, movies and playlists, and carry on where you stopped."
        footer="Videos play in YouTube’s own player and need the internet; nothing is downloaded. Turning Streaming off keeps everything you saved.">
        <Toggle label="Enable Streaming" desc="Adds Streaming under Music → Create & add." checked={s.streamingEnabled} onChange={(v) => { if (!v) stop(); void saveSettings({ streamingEnabled: v }) }} />
        <Row label="YouTube playback" desc={user ? 'Your video list, collections and history are backed up to your Google account.' : 'Saved on this device. Sign in with Google (Profile & account) to back it up.'}>
          <Status tone={net === 'offline' ? 'warn' : 'good'}>{net === 'offline' ? 'Unavailable offline' : 'Available'}</Status>
        </Row>
        <Toggle label="Keep watch history" desc="When off, nothing new is recorded." checked={s.watchHistoryOn} onChange={(watchHistoryOn) => void saveSettings({ watchHistoryOn })} />
        <Toggle label="Show Continue Watching" checked={s.continueWatchingOn} onChange={(continueWatchingOn) => void saveSettings({ continueWatchingOn })} />
        <Toggle label="Save playback position" desc="Needs watch history." checked={s.savePositionOn} onChange={(savePositionOn) => void saveSettings({ savePositionOn })} />
        {s.streamingEnabled && <NavRow to="/streaming" icon={Clapperboard} label="Open Streaming" />}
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
        {ask === 'history' ? `Removes ${n(count?.history, 'history entry').replace('entrys', 'entries')}, including where you stopped. Saved videos and collections stay.`
          : `Removes ${n(count?.videos, 'video')}, ${n(count?.collections, 'collection')} and all watch history from this device. Export a backup first (Settings → Your data) if you might want them back.`}
      </Confirm>
    </>
  )
}
