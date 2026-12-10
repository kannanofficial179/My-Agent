import { useEffect, useRef, useState } from 'react'
import { SYNC_DB, closeSyncNotes } from '@/music/sync'
import { useSearchParams, useNavigate, Link } from 'react-router-dom'
import { Clapperboard, ChevronRight, ChevronLeft, Plug, Palette, Bell, UserRound, Bot, Brain, Gamepad2, Info, Download, Upload, Database, ShieldCheck, Trash2, FileText, AlertTriangle, Volume2, Gauge } from 'lucide-react'
import { GameSettings } from '@/components/GameSettings'
import { PASettings } from '@/components/PASettings'
import { DisplayModeSetting } from '@/components/DisplayMode'
import { Moon, Sun } from 'lucide-react'
import { Badge, Button, Card, Modal, PageHeader, Segmented } from '@/components/ui'
import { useApp } from '@/store/app'
import { PluginCenter } from '@/components/PluginCenter'
import { forgetAll } from '@/plugins/center/manager'
import { MusicDiagnostics } from '@/music/ui/Diagnostics'
import { StreamingCard } from '@/music/ui/StreamStatus'
import { enableSysNotify, sysNotifyState, sysNotify } from '@/lib/sysNotify'
import { AccountCard } from '@/components/AccountCard'
import { UpdateCard } from '@/components/UpdateCard'
import { ProfileCard } from '@/components/ProfileCard'
import { applyBackup, createBackup, downloadText, exportAllPgn, parseBackup, type BackupSummary } from '@/db/backup'
import { wipeAll } from '@/db/db'
import { LEVELS, PERSONALITIES } from '@/engine/difficulty'
import { sfx } from '@/lib/sound'
import type { Settings as S } from '@/db/types'
import { AssistantSettings } from '@/agent/ui/AssistantSettings'
import { BoboSettings } from '@/voice/BoboUi'
import { MemorySettings } from '@/components/MemorySettings'
import { ApiUsage } from '@/components/ApiUsage'
import { StorageUsage } from '@/components/StorageUsage'
import { StreamingSettings } from '@/streaming/StreamingSettings'

function Toggle({ label, desc, value, onChange }: { label: string; desc?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2.5">
      <span><span className="text-sm">{label}</span>{desc && <span className="block text-xs text-muted">{desc}</span>}</span>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="relative h-6 w-11 shrink-0 rounded-full bg-surface-3 transition peer-checked:bg-accent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" aria-hidden />
    </label>
  )
}

const SECTIONS = [
  { id: 'modules', label: 'Modules', hint: 'Streaming (videos)', icon: Clapperboard },
  { id: 'plugins', label: 'Plugins', hint: 'Mail, GitHub, Todoist and more', icon: Plug },
  { id: 'appearance', label: 'Appearance', hint: 'Theme, board, animations', icon: Palette },
  { id: 'notifications', label: 'Notifications', hint: 'Phone alerts', icon: Bell },
  { id: 'play', label: 'Sound & chess', hint: 'Volume, AI level, analysis', icon: Volume2 },
  { id: 'account', label: 'Profile & account', hint: 'Name, Google sign-in', icon: UserRound },
  { id: 'assistant', label: 'Assistant', hint: 'Reminders, voice, replies', icon: Bot },
  { id: 'games', label: 'Games', hint: 'Show, hide, reset', icon: Gamepad2 },
  { id: 'memory', label: 'Memory', hint: 'What Bobo remembers', icon: Brain },
  { id: 'usage', label: 'API usage', hint: 'Limits and calls used today', icon: Gauge },
  { id: 'data', label: 'Your data', hint: 'Storage, backup, restore, delete', icon: Database },
  { id: 'about', label: 'Updates & about', hint: 'Version and licences', icon: Info },
] as const

export default function Settings() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const open = SECTIONS.find((x) => x.id === params.get('s'))
  useEffect(() => { window.scrollTo(0, 0) }, [open?.id])
  const { settings: s, patchSettings, notify, reload } = useApp()
  const set = (p: Partial<S>) => patchSettings(p)
  const fileRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<{ summary: BackupSummary; data: Record<string, unknown[]> } | null>(null)
  const [importErr, setImportErr] = useState('')
  const [mode, setMode] = useState<'replace' | 'merge'>('merge')
  const [wipe, setWipe] = useState(false)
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
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={open?.label ?? 'Settings'} actions={<button onClick={() => set({ theme: s.theme === 'dark' ? 'light' : 'dark' })} aria-label="Toggle theme" className="grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-muted transition hover:text-ink">{s.theme === 'dark' ? <Sun size={18} strokeWidth={1.75} /> : <Moon size={18} strokeWidth={1.75} />}</button>} />
      {!open ? (
        <nav aria-label="Settings sections">
          <Card className="divide-y divide-line !py-1">
            {SECTIONS.map((x) => (
              <Link key={x.id} to={`?s=${x.id}`} className="flex items-center gap-3 py-3 transition active:scale-[0.99]">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><x.icon size={19} strokeWidth={1.75} /></span>
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{x.label}</span><span className="block truncate text-[12.5px] text-muted">{x.hint}</span></span>
                <ChevronRight size={18} className="shrink-0 text-muted" />
              </Link>
            ))}
          </Card>
        </nav>
      ) : (
      <div className="space-y-6">
        <Link to="/settings" replace onClick={(e) => { if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) { e.preventDefault(); navigate(-1) } }} className="inline-flex items-center gap-1 text-[14px] font-medium text-accent"><ChevronLeft size={17} />All settings</Link>
        {open.id === 'modules' && <StreamingSettings />}
        {open.id === 'memory' && <MemorySettings />}
        {open.id === 'usage' && <ApiUsage />}
        {open.id === 'plugins' && <PluginCenter />}
        {open.id === 'play' && <StreamingCard />}
        {open.id === 'data' && <StorageUsage />}
        {open.id === 'data' && <MusicDiagnostics />}
        {open.id === 'appearance' && (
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
        )}
        {open.id === 'notifications' && <PhoneNotifications />}
        {open.id === 'play' && (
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
        )}

        {open.id === 'account' && <><ProfileCard /><AccountCard /></>}
        {open.id === 'assistant' && <><BoboSettings /><PASettings /><AssistantSettings /></>}
        {open.id === 'games' && <GameSettings />}

        {open.id === 'data' && (
        <Card className="space-y-5">
          <div className="flex items-center gap-2"><Database size={20} className="text-accent" /><h2 className="text-xl font-semibold">Your data</h2></div>
          <p className="text-sm text-muted">Your data stays on this device. Export a backup now and then.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={backup} icon={<Download size={16} />}>Export full backup (JSON)</Button>
            <Button onClick={async () => downloadText('hobbay-games.pgn', await exportAllPgn(), 'application/x-chess-pgn')} icon={<FileText size={16} />}>Export games (PGN)</Button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void chooseFile(f); e.target.value = '' }} />
            <Button onClick={() => fileRef.current?.click()} icon={<Upload size={16} />}>Restore from backup…</Button>
          </div>
          {importErr && <div className="flex items-start gap-2 rounded-xl bg-bad/10 p-3 text-sm text-bad" role="alert"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{importErr}</div>}
          <div className="border-t border-line pt-4"><Button variant="danger" onClick={() => setWipe(true)} icon={<Trash2 size={16} />}>Delete all data…</Button></div>
        </Card>

        )}

        {open.id === 'about' && <>
        <UpdateCard />

        <Card className="space-y-2 text-sm text-muted">
          <div className="flex items-center gap-2 text-ink"><ShieldCheck size={18} className="text-accent" /><b>About &amp; licences</b></div>
          <p>Works offline; no analytics. Chess rules by chess.js (BSD-2). Engine: Stockfish 19 (GPL-3.0, licence at /engine/LICENSE-stockfish-GPL3.txt).</p>
        </Card>
        </>}
      </div>
      )}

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
        <div className="mt-4 flex justify-end gap-2"><Button onClick={() => setWipe(false)}>Cancel</Button><Button variant="danger" onClick={async () => { await wipeAll(); await forgetAll(); await closeSyncNotes(); indexedDB.deleteDatabase(SYNC_DB); localStorage.clear(); location.hash = '#/'; location.reload() }}>Delete everything</Button></div>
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
      <p className="text-sm text-muted">Alarms and reminders also appear as phone notifications, as long as Hobbay is still running in the background.</p>
      <div className="flex flex-wrap items-center gap-3"><Badge>{label}</Badge>
        {state !== 'granted' && state !== 'unsupported' && <Button onClick={async () => setState(await enableSysNotify())}>Allow notifications</Button>}
        {state === 'granted' && <Button variant="ghost" onClick={() => { setTimeout(() => void sysNotify('Hobbay', 'Phone notifications are working.'), 4000) }}>Test (switch apps for 4 s)</Button>}
        {state === 'denied' && <span className="text-xs text-muted">Allow Hobbay in Android Settings → Apps → Hobbay → Notifications.</span>}
      </div>
    </Card>
  )
}
