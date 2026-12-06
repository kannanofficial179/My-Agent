import { useState } from 'react'
import { Cloud, CloudOff, Download, Loader2, LogIn, LogOut, RefreshCw, UserRound } from 'lucide-react'
import { Button, Card } from './ui'
import { useAuth } from '@/lib/auth'
import { pullFromCloud, pushToCloud, useCloud } from '@/lib/cloud'
import { firebaseConfigured, missingFirebaseConfig } from '@/lib/firebase'
import { useApp } from '@/store/app'

/** Settings card: Google account, cloud sync status, manual sync / restore. */
export function AccountCard() {
  const { user, signIn, signOut, busy, error } = useAuth(); const { status, lastSyncedAt, message } = useCloud(); const { notify, reload } = useApp()
  const [working, setWorking] = useState(false)
  const syncing = working || status === 'syncing'
  const run = async (kind: 'push' | 'pull') => {
    setWorking(true)
    if (kind === 'push') { const ok = await pushToCloud({ force: true }); if (ok) notify({ title: 'Saved to the cloud', kind: 'success' }) }
    else { const n = await pullFromCloud(); if (useCloud.getState().status !== 'error') { await reload(); notify({ title: n ? 'Restored from the cloud' : 'Nothing in the cloud yet', kind: n ? 'success' : 'info' }) } }
    setWorking(false)
  }
  return (
    <Card className="space-y-4">
      <div className="flex items-center gap-2">{firebaseConfigured ? <Cloud size={20} className="text-accent" /> : <CloudOff size={20} className="text-muted" />}<h2 className="text-xl font-semibold">Account &amp; cloud sync</h2></div>
      {!firebaseConfigured ? (
        <p className="text-sm text-muted">Cloud sync is off because <code>.env</code> is missing {missingFirebaseConfig.join(', ')}. Add the Firebase values and restart the dev server.</p>
      ) : !user ? (
        <>
          <p className="text-sm text-muted">Sign in with Google to back up your data to your private cloud space and use it on other devices.</p>
          <Button variant="primary" onClick={() => void signIn()} disabled={busy} icon={busy ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}>Sign in with Google</Button>
          {error && <p role="alert" className="text-sm text-[#b4506a]">{error}</p>}
        </>
      ) : (
        <>
          <div className="flex items-center gap-3">
            {user.photo ? <img src={user.photo} alt="" referrerPolicy="no-referrer" className="h-11 w-11 rounded-full" /> : <div className="grid h-11 w-11 place-items-center rounded-full bg-surface-2"><UserRound size={20} /></div>}
            <div className="min-w-0"><div className="truncate font-medium">{user.name}</div><div className="truncate text-sm text-muted">{user.email}</div></div>
          </div>
          <p className="text-sm text-muted" role="status">{syncing ? 'Syncing…' : status === 'error' ? '' : lastSyncedAt ? `Last saved to the cloud ${new Date(lastSyncedAt).toLocaleString([], { hour12: true })}. It updates automatically.` : 'Not synced yet.'}</p>
          {status === 'error' && message && <p role="alert" className="rounded-xl bg-bad/10 p-3 text-sm text-bad">{message}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void run('push')} disabled={syncing} icon={syncing ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}>Sync now</Button>
            <Button onClick={() => void run('pull')} disabled={syncing} icon={<Download size={16} />}>Restore from cloud</Button>
            <Button onClick={() => void signOut()} icon={<LogOut size={16} />}>Sign out</Button>
          </div>
        </>
      )}
    </Card>
  )
}
