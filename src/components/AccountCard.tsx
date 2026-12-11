import { useState } from 'react'
import { Cloud, CloudOff, Download, LogIn, LogOut, RefreshCw, UserRound } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { pullFromCloud, pushToCloud, useCloud } from '@/lib/cloud'
import { firebaseConfigured, missingFirebaseConfig } from '@/lib/firebase'
import { useMusicSync } from '@/music/sync'
import { useNetwork } from '@/lib/network'
import { useApp } from '@/store/app'
import { Action, Actions, Confirm, ErrorState, Row, Section, Status } from '@/settings/kit'

const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', hour12: true })

/** Settings card: Google account, cloud sync status, manual sync / restore. */
export function AccountCard() {
  const { user, signIn, signOut, busy, error } = useAuth()
  const { status, lastSyncedAt, message } = useCloud(); const music = useMusicSync(); const online = useNetwork((n) => n.status) !== 'offline'
  const notify = useApp((s) => s.notify); const reload = useApp((s) => s.reload)
  const [restore, setRestore] = useState(false)
  const syncing = status === 'syncing'

  const push = async () => { if (await pushToCloud({ force: true })) notify({ title: 'Saved to the cloud', kind: 'success' }) }
  const pull = async () => {
    const n = await pullFromCloud()
    if (useCloud.getState().status === 'error') throw new Error(useCloud.getState().message ?? 'The cloud copy couldn’t be read.')
    await reload(); notify({ title: n ? 'Restored from the cloud' : 'Nothing in the cloud yet', kind: n ? 'success' : 'info' })
  }

  if (!firebaseConfigured) return (
    <Section title="Account & cloud sync" icon={CloudOff} footer={`This copy was built without account sync (missing ${missingFirebaseConfig.join(', ')}).`}>
      <Row label="Cloud sync" desc="Your data stays on this device."><Status>Not available</Status></Row>
    </Section>
  )
  if (!user) return (
    <Section title="Account & cloud sync" icon={Cloud} description="Sign in with Google to back up your data to your private cloud space and use it on other devices.">
      <Row label="Google account"><Status>Not signed in</Status></Row>
      {error && <ErrorState message={error} />}
      <Actions><Action variant="primary" disabled={busy || !online} icon={<LogIn size={16} />} busyLabel="Opening Google…" onRun={signIn}>Sign in with Google</Action>{!online && <span className="text-[12.5px] text-muted">Signing in needs the internet.</span>}</Actions>
    </Section>
  )
  const musicText = { off: 'Off', syncing: 'Syncing…', synced: 'Up to date', offline: 'Waiting for the internet', error: 'Failed' }[music.state]
  return (
    <>
      <Section title="Account & cloud sync" icon={Cloud} footer="Your data is backed up automatically while you use the app. Restoring merges the cloud copy into this device.">
        <div className="flex items-center gap-3 py-3">
          {user.photo ? <img src={user.photo} alt="" referrerPolicy="no-referrer" className="size-11 rounded-full" /> : <div className="grid size-11 place-items-center rounded-full bg-surface-2"><UserRound size={20} /></div>}
          <div className="min-w-0"><div className="truncate font-medium">{user.name}</div><div className="truncate text-sm text-muted">{user.email}</div></div>
        </div>
        <Row label="Backup" desc={lastSyncedAt ? `Last saved to the cloud ${when(lastSyncedAt)}` : 'Not saved to the cloud yet'}>
          <span role="status"><Status tone={syncing ? 'accent' : status === 'error' ? 'bad' : !online ? 'warn' : lastSyncedAt ? 'good' : 'muted'}>{syncing ? 'Syncing…' : status === 'error' ? 'Failed' : !online ? 'Offline' : lastSyncedAt ? 'Saved' : 'Pending'}</Status></span>
        </Row>
        {status === 'error' && message && <ErrorState message={message} />}
        {music.state !== 'off' && <Row label="Music library sync" desc={[music.pending ? `${music.pending} change${music.pending === 1 ? '' : 's'} waiting to be sent` : 'No changes waiting', music.at ? `last synced ${when(music.at)}` : ''].filter(Boolean).join(' · ')}>
          <Status tone={music.state === 'synced' ? 'good' : music.state === 'error' ? 'bad' : 'warn'}>{musicText}</Status>
        </Row>}
        {music.state === 'error' && music.message && <ErrorState message={music.message} />}
        <Actions>
          <Action variant="primary" disabled={syncing || !online} icon={<RefreshCw size={16} />} busyLabel="Syncing…" onRun={push}>Sync now</Action>
          <Action disabled={syncing || !online} icon={<Download size={16} />} onRun={() => setRestore(true)}>Restore from cloud…</Action>
          <Action variant="ghost" icon={<LogOut size={16} />} onRun={signOut}>Sign out</Action>
        </Actions>
      </Section>
      <Confirm open={restore} title="Restore from the cloud?" confirmLabel="Restore" danger={false} onClose={() => setRestore(false)} onConfirm={pull}>
        The cloud copy is merged into this device. Where both have the same item, the cloud version replaces the one here. Items only on this device are kept.
      </Confirm>
    </>
  )
}
