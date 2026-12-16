import { dateKey } from '@/pa/logic'
import { useRef, useState } from 'react'
import { Archive, Download, FileText, Trash2, Upload } from 'lucide-react'
import { Segmented } from '@/components/ui'
import { StorageUsage } from '@/components/StorageUsage'
import { applyBackup, createBackup, downloadText, exportAllPgn, parseBackup, type BackupSummary } from '@/db/backup'
import { wipeAll } from '@/db/db'
import { useAuth } from '@/lib/auth'
import { MusicDiagnostics } from '@/music/ui/Diagnostics'
import { SYNC_DB, closeSyncNotes } from '@/music/sync'
import { forgetAll } from '@/plugins/center/manager'
import { useApp } from '@/store/app'
import { Action, Actions, Confirm, ErrorState, Section } from './kit'

async function exportBackup() {
  downloadText(`hobbay-backup-${dateKey(new Date())}.json`, await createBackup())
  localStorage.setItem('gm-backups', String(Number(localStorage.getItem('gm-backups') ?? 0) + 1))
  useApp.getState().notify({ title: 'Backup exported', body: 'Keep the file somewhere safe — it contains all your data.', kind: 'success' })
  void useApp.getState().checkAchievements()
}

/** Signs out first: a signed-in app would otherwise copy the cloud data straight back after the restart. */
export async function deleteEverything() {
  if (useAuth.getState().user) await useAuth.getState().signOut()
  await wipeAll(); await forgetAll(); await closeSyncNotes(); indexedDB.deleteDatabase(SYNC_DB); localStorage.clear()
  location.hash = '#/'; location.reload()
}

export function DataPage() {
  const reload = useApp((s) => s.reload); const notify = useApp((s) => s.notify); const signedIn = useAuth((a) => !!a.user)
  const fileRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<{ summary: BackupSummary; data: Record<string, unknown[]> } | null>(null)
  const [importErr, setImportErr] = useState('')
  const [mode, setMode] = useState<'replace' | 'merge'>('merge')
  const [wipe, setWipe] = useState(false)

  const chooseFile = async (f: File) => {
    setImportErr(''); setMode('merge')
    try {
      const r = parseBackup(await f.text())
      if (r.ok) setPending(r); else setImportErr(r.error)
    } catch { setImportErr('That file couldn’t be read.') }
  }
  const restore = async () => {
    if (!pending) return
    await applyBackup(pending.data, mode)
    await reload()
    notify({ title: 'Backup restored', body: mode === 'replace' ? 'Your previous data was replaced.' : 'Backup merged with existing data.', kind: 'success' })
  }

  return (
    <>
      <StorageUsage />
      <Section title="Backup & restore" icon={Archive} description="Your data stays on this device. Export a backup now and then.">
        <Actions>
          <Action variant="primary" icon={<Download size={16} />} busyLabel="Exporting…" failed="The backup couldn’t be created." onRun={exportBackup}>Export full backup (JSON)</Action>
          <Action icon={<FileText size={16} />} busyLabel="Exporting…" failed="The games couldn’t be exported." onRun={async () => downloadText('hobbay-games.pgn', await exportAllPgn(), 'application/x-chess-pgn')}>Export games (PGN)</Action>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden aria-label="Backup file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void chooseFile(f); e.target.value = '' }} />
          <Action icon={<Upload size={16} />} onRun={() => fileRef.current?.click()}>Restore from backup…</Action>
        </Actions>
        {importErr && <ErrorState message={importErr} />}
      </Section>
      <MusicDiagnostics />
      <Section title="Delete data" icon={Trash2} description="Removes everything Hobbay has stored on this device.">
        <Actions><Action variant="danger" icon={<Trash2 size={16} />} onRun={() => setWipe(true)}>Delete all data…</Action></Actions>
      </Section>

      <Confirm open={!!pending} title="Restore backup" confirmLabel={mode === 'replace' ? 'Replace my data' : 'Merge backup'} danger={mode === 'replace'} onClose={() => setPending(null)} onConfirm={restore}>
        {pending && <div className="space-y-3">
          <p>Backup created {new Date(pending.summary.exportedAt).toLocaleString([], { hour12: true })}. It contains:</p>
          <div className="grid grid-cols-2 gap-1.5">{Object.entries(pending.summary.counts).filter(([, n]) => n > 0).map(([k, n]) => <div key={k} className="flex justify-between gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5"><span className="min-w-0 truncate">{k}</span><b className="text-ink">{n}</b></div>)}</div>
          <Segmented value={mode} onChange={setMode} label="Restore mode" options={[{ value: 'merge', label: 'Merge with current data' }, { value: 'replace', label: 'Replace current data' }]} />
          <p className={mode === 'replace' ? 'rounded-xl bg-bad/10 p-3 text-bad' : 'rounded-xl bg-surface-2 p-3'}>{mode === 'replace' ? 'Warning: this deletes everything currently stored on this device and replaces it with the backup. Export a backup first if you might need it.' : 'Items in the backup overwrite items with the same ID; everything else is kept.'}</p>
        </div>}
      </Confirm>
      <Confirm open={wipe} title="Delete all data?" confirmLabel="Delete everything" onClose={() => setWipe(false)} onConfirm={deleteEverything}>
        <p>This permanently removes your profile, settings, notes, tasks, reminders, calendar, music and videos, games and progress, Bobo’s chats and memory, saved keys and plugin sign-ins from this device. It can’t be undone.</p>
        {signedIn && <p className="mt-2">You’ll be signed out. The copy in your Google account is not deleted, and signing in again brings it back.</p>}
        <div className="mt-3"><Action icon={<Download size={16} />} busyLabel="Exporting…" failed="The backup couldn’t be created." onRun={exportBackup}>Export a backup first</Action></div>
      </Confirm>
    </>
  )
}
