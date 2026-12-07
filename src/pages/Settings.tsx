import { useEffect, useRef, useState } from 'react'
import { Download, Upload, Database, ShieldCheck, Wifi, Trash2, Cpu, HardDrive, FileText, AlertTriangle, CheckCircle2, Volume2 } from 'lucide-react'
import { GameSettings } from '@/components/GameSettings'
import { PASettings } from '@/components/PASettings'
import { DisplayModeSetting } from '@/components/DisplayMode'
import { Moon, Sun } from 'lucide-react'
import { Badge, Button, Card, Modal, PageHeader, Segmented } from '@/components/ui'
import { useApp } from '@/store/app'
import { PluginsCard } from '@/components/PluginsCard'
import { enableSysNotify, sysNotifyState, sysNotify } from '@/lib/sysNotify'
import { AccountCard } from '@/components/AccountCard'
import { UpdateCard } from '@/components/UpdateCard'
import { ProfileCard } from '@/components/ProfileCard'
import { applyBackup, createBackup, downloadText, exportAllPgn, parseBackup, type BackupSummary } from '@/db/backup'
import { wipeAll } from '@/db/db'
import { LEVELS, PERSONALITIES } from '@/engine/difficulty'
import { getAnalysisEngine } from '@/engine/browser'
import { sfx } from '@/lib/sound'
import type { Settings as S } from '@/db/types'
import { AssistantSettings } from '@/agent/ui/AssistantSettings'

function Toggle({ label, desc, value, onChange }: { label: string; desc?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2.5">
      <span><span className="text-sm">{label}</span>{desc && <span className="block text-xs text-muted">{desc}</span>}</span>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="relative h-6 w-11 shrink-0 rounded-full bg-surface-3 transition peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" aria-hidden />
    </label>
  )
}

export default function Settings() {
  const { settings: s, patchSettings, notify, reload } = useApp()
  const set = (p: Partial<S>) => patchSettings(p)
  const fileRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<{ summary: BackupSummary; data: Record<string, unknown[]> } | null>(null)
  const [importErr, setImportErr] = useState('')
  const [mode, setMode] = useState<'replace' | 'merge'>('merge')
  const [wipe, setWipe] = useState(false)
  const [storage, setStorage] = useState<{ used: number; quota: number; persisted: boolean } | null>(null)
  const [engineTest, setEngineTest] = useState<string>('')
  const [sw, setSw] = useState<string>('checking…')

  useEffect(() => {
    void (async () => {
      try {
        const est = await navigator.storage?.estimate?.()
        const persisted = (await navigator.storage?.persisted?.()) ?? false
        setStorage({ used: est?.usage ?? 0, quota: est?.quota ?? 0, persisted })
      } catch { /* unavailable */ }
      try { const reg = await navigator.serviceWorker?.getRegistration(); setSw(reg?.active ? 'Active — app shell and engine cached' : 'Not active (development mode, or first visit)') } catch { setSw('Unsupported in this browser') }
    })()
  }, [])

  const backup = async () => {
    downloadText(`hobbay-backup-${new Date().toISOString().slice(0, 10)}.json`, await createBackup())
    localStorage.setItem('gm-backups', String(Number(localStorage.getItem('gm-backups') ?? 0) + 1))
    notify({ title: 'Backup exported', body: 'Keep the file somewhere safe — it contains all your data.', kind: 'success' })
    void useApp.getState().checkAchievements()
  }
  const chooseFile = async (f: File) => {
    setImportErr('')
    const r = parseBackup(await f.text())
    if (!r.ok) { setImportErr(r.error); return }
    setPending(r)
  }
  const doRestore = async () => {
    if (!pending) return
    await applyBackup(pending.data, mode)
    setPending(null)
    await reload()
    notify({ title: 'Backup restored', body: mode === 'replace' ? 'Your previous data was replaced.' : 'Backup merged with existing data.', kind: 'success' })
  }
  const test = async () => {
    setEngineTest('Starting engine…')
    const t = Date.now()
    try { const e = await getAnalysisEngine(); const r = await e.search('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { depth: 12 }); setEngineTest(`Stockfish answered ${r.bestmove} at depth 12 in ${Date.now() - t} ms — running locally${navigator.onLine ? '' : ', offline'}.`) }
    catch { setEngineTest('The engine did not respond.') }
  }
  const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Settings" actions={<button onClick={() => set({ theme: s.theme === 'dark' ? 'light' : 'dark' })} aria-label="Toggle theme" className="grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-muted transition hover:text-ink">{s.theme === 'dark' ? <Sun size={18} strokeWidth={1.75} /> : <Moon size={18} strokeWidth={1.75} />}</button>} />
      <div className="space-y-6">
        <Card className="divide-y divide-line">
          <h2 className="pb-3 text-xl font-semibold">Appearance &amp; board</h2>
          <div className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="text-sm">Theme</span><Segmented value={s.theme} onChange={(theme) => set({ theme })} label="Theme" options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} /></div>
          <DisplayModeSetting />
          <div className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="text-sm">Board colours</span><Segmented value={s.boardTheme} onChange={(boardTheme) => set({ boardTheme })} label="Board theme" options={[{ value: 'walnut', label: 'Walnut' }, { value: 'classic', label: 'Maple' }, { value: 'emerald', label: 'Sage' }, { value: 'midnight', label: 'Slate' }]} /></div>
          <Toggle label="Show coordinates" value={s.showCoordinates} onChange={(v) => set({ showCoordinates: v })} />
          <Toggle label="Show legal-move dots" value={s.showLegalMoves} onChange={(v) => set({ showLegalMoves: v })} />
          <Toggle label="Highlight last move" value={s.highlightLastMove} onChange={(v) => set({ highlightLastMove: v })} />
          <Toggle label="Piece animations" value={s.animations} onChange={(v) => set({ animations: v })} />
          <Toggle label="Reduce motion" desc="Minimise animations across the app." value={s.reducedMotion} onChange={(v) => set({ reducedMotion: v })} />
        </Card>
        <PhoneNotifications />
        <PluginsCard />
        <Card className="divide-y divide-line">
          <h2 className="pb-3 text-xl font-semibold">Sound &amp; play</h2>
          <Toggle label="Sound effects" desc="Generated on-device; no audio files." value={s.sound} onChange={(v) => set({ sound: v })} />
          <div className="flex items-center gap-3 py-3"><Volume2 size={16} className="text-muted" /><input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set({ volume: Number(e.target.value) })} onMouseUp={() => sfx.move()} aria-label="Volume" className="flex-1 accent-[var(--accent)]" /><span className="w-10 text-right text-sm tabular-nums">{Math.round(s.volume * 100)}%</span></div>
          <Toggle label="Autosave games after every move" value={s.autoSave} onChange={(v) => set({ autoSave: v })} />
          <Toggle label="Confirm before resigning" value={s.confirmResign} onChange={(v) => set({ confirmResign: v })} />
          <div className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="text-sm">Default AI level</span><select value={s.defaultLevel} onChange={(e) => set({ defaultLevel: Number(e.target.value) })} aria-label="Default level" className="h-10 rounded-xl border border-line bg-surface-2 px-3 text-sm">{LEVELS.map((l) => <option key={l.id} value={l.id}>{l.id}. {l.name}</option>)}</select></div>
          <div className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="text-sm">Default personality</span><select value={s.defaultPersonality} onChange={(e) => set({ defaultPersonality: e.target.value })} aria-label="Default personality" className="h-10 rounded-xl border border-line bg-surface-2 px-3 text-sm">{PERSONALITIES.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="text-sm">Analysis depth<span className="block text-xs text-muted">Deeper = slower but more reliable labels.</span></span><Segmented value={s.analysisDepth} onChange={(analysisDepth) => set({ analysisDepth })} label="Analysis depth" options={[{ value: 10, label: 'Quick (10)' }, { value: 12, label: 'Standard (12)' }, { value: 16, label: 'Deep (16)' }]} /></div>
        </Card>

        <ProfileCard />

        <AccountCard />

        <PASettings />
        <AssistantSettings />
        <GameSettings />

        <Card className="space-y-5">
          <div className="flex items-center gap-2"><Database size={20} className="text-accent" /><h2 className="text-xl font-semibold">Your data</h2></div>
          <p className="text-sm text-muted">Everything — games, analysis, progress, puzzles, achievements and settings — is stored in this browser’s IndexedDB. It works fully offline. If you sign in above, a private copy is also saved to your cloud account. Browsers can clear site data, so a backup now and then is still wise.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={backup} icon={<Download size={16} />}>Export full backup (JSON)</Button>
            <Button onClick={async () => downloadText('hobbay-games.pgn', await exportAllPgn(), 'application/x-chess-pgn')} icon={<FileText size={16} />}>Export games (PGN)</Button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void chooseFile(f); e.target.value = '' }} />
            <Button onClick={() => fileRef.current?.click()} icon={<Upload size={16} />}>Restore from backup…</Button>
          </div>
          {importErr && <div className="flex items-start gap-2 rounded-xl bg-bad/10 p-3 text-sm text-bad" role="alert"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{importErr}</div>}
          {storage && <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2 p-3 text-sm"><HardDrive size={16} className="text-muted" />Using {mb(storage.used)} of {mb(storage.quota)} · {storage.persisted ? <Badge tone="good">Persistent storage</Badge> : <><Badge tone="warn">Best-effort storage</Badge><Button size="sm" onClick={async () => { const ok = await navigator.storage.persist?.(); setStorage({ ...storage, persisted: !!ok }); notify({ title: ok ? 'Storage will persist' : 'Browser declined', kind: ok ? 'success' : 'warn' }) }}>Request persistence</Button></>}</div>}
          <div className="border-t border-line pt-4"><Button variant="danger" onClick={() => setWipe(true)} icon={<Trash2 size={16} />}>Delete all data…</Button></div>
        </Card>

        <UpdateCard />

        <Card className="space-y-3">
          <div className="flex items-center gap-2"><Wifi size={20} className="text-accent" /><h2 className="text-xl font-semibold">Offline status</h2></div>
          <ul className="space-y-1.5 text-sm"><li className="flex items-center gap-2"><CheckCircle2 size={15} className="text-good" />Network: {navigator.onLine ? 'online (not required)' : 'offline — all features work'}</li><li className="flex items-center gap-2"><CheckCircle2 size={15} className="text-good" />Service worker: {sw}</li></ul>
          <div className="flex flex-wrap items-center gap-3"><Button onClick={test} icon={<Cpu size={16} />}>Test local engine</Button><span className="text-sm text-muted">{engineTest}</span></div>
        </Card>

        <Card className="space-y-2 text-sm text-muted">
          <div className="flex items-center gap-2 text-ink"><ShieldCheck size={18} className="text-accent" /><b>About &amp; licences</b></div>
          <p>Hobbay is local-first: it works fully offline, with optional Google sign-in for a private cloud backup and no analytics. Chess rules by chess.js (BSD-2). Engine: Stockfish 19 (lite, single-thread WASM build by Stockfish.js), licensed GPL-3.0 — its licence is bundled at /engine/LICENSE-stockfish-GPL3.txt. Strength labels are nominal; move quality and accuracy are engine estimates, not intelligence scores.</p>
        </Card>
      </div>

      <Modal open={!!pending} onClose={() => setPending(null)} title="Restore backup" wide>
        {pending && <div className="space-y-4">
          <p className="text-sm text-muted">Backup created {new Date(pending.summary.exportedAt).toLocaleString([], { hour12: true })}. It contains:</p>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">{Object.entries(pending.summary.counts).filter(([, n]) => n > 0).map(([k, n]) => <div key={k} className="flex justify-between rounded-lg bg-surface-2 px-3 py-1.5"><span className="text-muted">{k}</span><b>{n}</b></div>)}</div>
          <Segmented value={mode} onChange={setMode} label="Restore mode" options={[{ value: 'merge', label: 'Merge with current data' }, { value: 'replace', label: 'Replace current data' }]} />
          <div className={mode === 'replace' ? 'flex gap-2 rounded-xl bg-bad/10 p-3 text-sm text-bad' : 'rounded-2xl bg-surface-2 p-3 text-sm text-muted'}>{mode === 'replace' ? <><AlertTriangle size={16} className="mt-0.5 shrink-0" />Warning: this deletes everything currently stored on this device and replaces it with the backup. Export a backup first if you might need it.</> : 'Items in the backup overwrite items with the same ID; everything else is kept.'}</div>
          <div className="flex justify-end gap-2"><Button onClick={() => setPending(null)}>Cancel</Button><Button variant={mode === 'replace' ? 'danger' : 'primary'} onClick={doRestore}>{mode === 'replace' ? 'Replace my data' : 'Merge backup'}</Button></div>
        </div>}
      </Modal>
      <Modal open={wipe} onClose={() => setWipe(false)} title="Delete all data?">
        <p className="text-sm text-muted">This permanently removes your profile, games, analysis, puzzle progress and achievements from this device. It cannot be undone — export a backup first.</p>
        <div className="mt-4 flex justify-end gap-2"><Button onClick={() => setWipe(false)}>Cancel</Button><Button variant="danger" onClick={async () => { await wipeAll(); localStorage.clear(); location.hash = '#/'; location.reload() }}>Delete everything</Button></div>
      </Modal>
    </div>
  )
}

function PhoneNotifications() {
  const [state, setState] = useState(sysNotifyState())
  const label = { granted: 'On', denied: 'Blocked', default: 'Off', unsupported: 'Not supported' }[state]
  return (
    <Card className="space-y-2">
      <h2 className="text-xl font-semibold">Phone notifications</h2>
      <p className="text-sm text-muted">Alarms, reminders and timers also show in your phone’s notification shade when Hobbay is in the background or the screen is off. Inside the app you see the in-app banner instead. They are sent by the app itself, so they only arrive while Hobbay is still running in the background — Android may stop it if you swipe it away or use battery saver.</p>
      <div className="flex flex-wrap items-center gap-3"><Badge>{label}</Badge>
        {state !== 'granted' && state !== 'unsupported' && <Button onClick={async () => setState(await enableSysNotify())}>Allow notifications</Button>}
        {state === 'granted' && <Button variant="ghost" onClick={() => { setTimeout(() => void sysNotify('Hobbay', 'Phone notifications are working.'), 4000) }}>Test (switch apps for 4 s)</Button>}
        {state === 'denied' && <span className="text-xs text-muted">Allow Hobbay in Android Settings → Apps → Hobbay → Notifications.</span>}
      </div>
    </Card>
  )
}
