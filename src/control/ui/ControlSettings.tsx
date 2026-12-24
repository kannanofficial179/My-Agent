import { useState } from 'react'
import { MonitorCog, Play, RotateCcw, ShieldCheck, Square } from 'lucide-react'
import { Button, Segmented } from '@/components/ui'
import { ConfirmModal } from '@/games/shared/ui'
import { Row, Section, Select, Toggle } from '@/settings/kit'
import { LEVELS } from '@/engine/difficulty'
import { MODULES } from '../allowlist'
import { stopNow } from '../engine'
import { useControl } from '../store'
import { LearningPanel } from '@/adaptive/ui/LearningPanel'
import { AccessSettings } from '../browser/ui/AccessSettings'
import { EffectsSettings } from '@/transform/EffectsSettings'
import type { ModuleId } from '../allowlist'

const SWATCHES: [string, string][] = [['Blue', ''], ['Cyan', '#06b6d4'], ['Violet', '#8b5cf6'], ['Pink', '#ec4899'], ['Coral', '#f97316'], ['Gold', '#eab308'], ['Green', '#22c55e'], ['White', '#e5e7eb']]
const SESSION: Record<string, string> = { off: 'Off', ready: 'Ready', running: 'Running', paused: 'Paused' }
const OUTCOME: Record<string, string> = { completed: 'Completed', failed: 'Failed', stopped: 'Stopped', interrupted: 'Interrupted', rejected: 'Refused', running: 'Running' }

export function ControlSettings() {
  const s = useControl()
  const [resetOpen, setResetOpen] = useState(false)
  const { prefs } = s
  const running = s.session === 'running' || s.session === 'paused'
  const toggleModule = (id: ModuleId, on: boolean) => void s.setPrefs({ modules: on ? [...prefs.modules, id] : prefs.modules.filter((m) => m !== id) })
  return (
    <div className="space-y-6" data-testid="control-settings">
      <AccessSettings />

      <LearningPanel />

      <Section title="Bobo inside Hobbay" icon={MonitorCog}
        description="Let Bobo operate Hobbay for you on screen — opening pages, typing, pressing buttons — and check the result before telling you it worked."
        footer="This part runs inside Hobbay itself and touches nothing outside it. Real websites need Chromium Access, above.">
        <Toggle label="Enable Chromium Control" desc={prefs.enabled ? 'On. Bobo can operate Hobbay when you ask.' : 'Off. Bobo only works in the background.'} checked={prefs.enabled} onChange={(v) => void s.setEnabled(v)} />
        <Row label="Session" desc={s.activity && running ? s.activity : undefined}>
          <span className="flex items-center gap-2">
            <span className="rounded-full bg-surface-2 px-3 py-1 text-[13px] font-medium" data-testid="control-session">{SESSION[s.session]}</span>
            {s.session === 'off' && <Button size="sm" variant="soft" disabled={!prefs.enabled} icon={<Play size={14} />} onClick={() => s.startSession()}>Start session</Button>}
            {s.session === 'ready' && <Button size="sm" variant="soft" onClick={() => s.endSession()}>End session</Button>}
            {running && <Button size="sm" variant="danger" icon={<Square size={13} />} onClick={() => stopNow()}>Stop immediately</Button>}
          </span>
        </Row>
        <Row label="Reset" desc="Back to the defaults (off), and clear the history below."><Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} disabled={running} onClick={() => setResetOpen(true)}>Reset</Button></Row>
      </Section>

      <Section title="Allowed modules" description="Bobo can only operate the parts of Hobbay you tick. This is checked before every step, not just here.">
        {MODULES.map((m) => <Toggle key={m.id} label={m.label} desc={m.hint} checked={prefs.modules.includes(m.id)} onChange={(v) => toggleModule(m.id, v)} />)}
      </Section>

      <Section title="How it works">
        <Row label="Speed" desc="How slowly Bobo types and clicks, so you can follow along."><Segmented label="Speed" value={prefs.speed} onChange={(v) => void s.setPrefs({ speed: v })} options={[{ value: 'fast', label: 'Fast' }, { value: 'normal', label: 'Normal' }, { value: 'slow', label: 'Slow' }]} /></Row>
        <Toggle label="Shield Hobbay while Bobo works" desc="Ignore taps and keys in Hobbay during a run so nothing gets disturbed. Stop and the Escape key always work." checked={prefs.blockInput} onChange={(v) => void s.setPrefs({ blockInput: v })} />
        <Toggle label="Do every Bobo command on screen" desc="Otherwise Bobo works quietly, and only operates the screen when you say “use Chromium Control to …” or ask it to play chess." checked={prefs.runAll} onChange={(v) => void s.setPrefs({ runAll: v })} />
      </Section>

      <Section title="Appearance" description="The glowing frame and pointer shown while Bobo works. Pick any colour — green and red are still used for done and failed.">
        <Row label="Frame colour" desc={prefs.color ? prefs.color.toUpperCase() : 'Default blue'}>
          <span className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Frame colour">
            {SWATCHES.map(([name, hex]) => (
              <button key={name} role="radio" aria-checked={prefs.color === hex} aria-label={name} title={name} onClick={() => void s.setPrefs({ color: hex })}
                className={'h-8 w-8 rounded-full ring-offset-2 ring-offset-bg transition ' + (prefs.color === hex ? 'ring-2 ring-ink' : 'ring-1 ring-line hover:scale-105')} style={{ background: hex || '#3b9cff' }} />
            ))}
            <label className="relative grid h-8 w-8 cursor-pointer place-items-center overflow-hidden rounded-full ring-1 ring-line" title="Choose your own colour" style={{ background: 'conic-gradient(#f43f5e, #eab308, #22c55e, #06b6d4, #6366f1, #f43f5e)' }}>
              <input type="color" aria-label="Custom colour" value={/^#[0-9a-f]{6}$/i.test(prefs.color) ? prefs.color : '#3b9cff'} onChange={(e) => void s.setPrefs({ color: e.target.value })} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            </label>
          </span>
        </Row>
        <div className="py-3"><div className="relative h-16 overflow-hidden rounded-2xl bg-surface-2" aria-hidden><div className="absolute inset-1 rounded-[14px]" style={{ boxShadow: 'inset 0 0 0 2px ' + (prefs.color || '#3b9cff') + ', inset 0 0 18px 2px color-mix(in srgb, ' + (prefs.color || '#3b9cff') + ' 45%, transparent)' }} /><span className="absolute inset-0 grid place-items-center text-[12px] text-muted">Preview</span></div></div>
      </Section>

      <EffectsSettings />

      <Section title="Chess player" description="Used when you ask Bobo to play, e.g. “Act as White and beat the chess AI”. Bobo uses Hobbay's own Intelligence and plays on the real board.">
        <Select label="Opponent" value={prefs.chess.opponentLevel} onChange={(v) => void s.setPrefs({ chess: { ...prefs.chess, opponentLevel: v } })} options={LEVELS.map((l) => ({ value: l.id, label: `${l.id}. ${l.name}` }))} />
        <Select label="Bobo's search depth" desc="Deeper is stronger and slower." value={prefs.chess.depth} onChange={(v) => void s.setPrefs({ chess: { ...prefs.chess, depth: v } })} options={[8, 10, 12, 14, 16, 18, 20].map((d) => ({ value: d, label: `Depth ${d}` }))} />
        <Select label="Longest thinking time per move" value={prefs.chess.moveMs} onChange={(v) => void s.setPrefs({ chess: { ...prefs.chess, moveMs: v } })} options={[500, 1000, 1200, 2000, 4000, 8000].map((d) => ({ value: d, label: `${d / 1000} s` }))} />
        <Toggle label="Explain moves" desc="Show a short reason under each move on the chess dashboard." checked={prefs.chess.explain} onChange={(v) => void s.setPrefs({ chess: { ...prefs.chess, explain: v } })} />
      </Section>

      <Section title="Always blocked" icon={ShieldCheck} description="Whatever modules you tick, working inside Hobbay never touches these. Websites are only reachable through Chromium Access, with its own warning and approvals.">
        <div className="space-y-1 py-3 text-[13px] text-muted">
          <p>• Other websites, other tabs, Gmail, Google Drive, and any web address.</p>
          <p>• Your computer: other apps, files, terminals and system commands.</p>
          <p>• Anything that is not a Hobbay page on your own account. Deleting something always asks you first.</p>
          {s.blocked.length > 0 && <p className="pt-1 text-ink">Blocked this session: {s.blocked.length} (latest: {s.blocked[0]})</p>}
        </div>
      </Section>

      <Section title="Recent automations" description="What Bobo operated, and whether it was verified.">
        {s.history.length === 0 ? <p className="py-4 text-[13px] text-muted">Nothing yet.</p> : s.history.slice(0, 15).map((h) => (
          <details key={h.id} className="py-3 text-[13px]">
            <summary className="flex cursor-pointer items-center justify-between gap-3"><span className="min-w-0 truncate font-medium">{h.goal}</span><span className="shrink-0 text-muted">{OUTCOME[h.outcome]} · {new Date(h.at).toLocaleString()}</span></summary>
            <ul className="mt-2 space-y-1 text-muted">
              {h.steps.map((st) => <li key={st.id}>{st.status === 'done' ? '✓' : st.status === 'failed' ? '✗' : '–'} {st.label}{st.verification ? ` — ${st.verification}` : ''}{st.error ? ` — ${st.error}` : ''}</li>)}
              {h.error && <li className="text-ink">{h.error}</li>}
            </ul>
          </details>
        ))}
        {s.history.length > 0 && <div className="py-3"><Button size="sm" variant="ghost" onClick={() => void s.clearHistory()}>Clear history</Button></div>}
      </Section>

      {s.log.length > 0 && <Section title="Activity log"><ul className="space-y-0.5 py-3 font-mono text-[12px] text-muted">{s.log.slice(0, 20).map((l, i) => <li key={i}>{l}</li>)}</ul></Section>}

      <ConfirmModal open={resetOpen} title="Reset Chromium Control?" body="It goes back to off, with default settings, and the history is cleared. Your notes, tasks, budgets and games are not touched." confirm="Reset" danger onClose={() => setResetOpen(false)} onConfirm={() => { setResetOpen(false); void s.reset() }} />
    </div>
  )
}
