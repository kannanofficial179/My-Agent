import { create } from 'zustand'
import { getSettingsRaw, saveSettingsRaw } from '@/db/db'
import { dropOldSettings } from '@/browser/migrate'
import { ALL_MODULES } from './allowlist'
import type { BorderState, HistoryEntry, Plan, Prefs, SessionStatus } from './types'

export const DEFAULT_PREFS: Prefs = {
  enabled: false,   // never on until the person turns it on
  modules: ALL_MODULES.filter((m) => m !== 'settings'),
  speed: 'normal', color: '', blockInput: true, runAll: false,
  chess: { depth: 14, moveMs: 1200, explain: true, opponentLevel: 6 },
}
const KEY = 'boboControl'
const RUN_KEY = 'gm-control-run'
const HISTORY_MAX = 60

export interface ChessView {
  side: 'w' | 'b'; opponent: string; levelId: number
  status: 'starting' | 'reading' | 'calculating' | 'moving' | 'verifying' | 'waiting' | 'paused' | 'finished' | 'stopped' | 'error'
  fen: string; sans: string[]; evalText: string; thinkMs: number; depth: number
  captured: { byBobo: string[]; byOpponent: string[] }
  result?: string; thought?: string; explanation?: string; error?: string; gameId?: string
}

interface State {
  loaded: boolean
  prefs: Prefs
  history: HistoryEntry[]
  session: SessionStatus
  sessionStartedAt: number | null
  border: BorderState
  activity: string
  plan: Plan | null
  blocked: string[]                 // refusals this session (external sites etc.)
  log: string[]
  confirm: { id: string; text: string } | null
  chess: ChessView | null
  notice: { kind: 'error' | 'ok'; text: string } | null

  load(): Promise<void>
  setPrefs(patch: Partial<Prefs>): Promise<void>
  setEnabled(on: boolean): Promise<void>
  startSession(): void
  endSession(): void
  reset(): Promise<void>
  pushHistory(p: Plan): void
  clearHistory(): Promise<void>
  say(line: string): void
  set(p: Partial<State>): void
}

export const useControl = create<State>((set, get) => {
  const persist = async () => { const { prefs, history } = get(); try { await saveSettingsRaw({ [KEY]: { prefs, history } }) } catch { /* storage unavailable: settings stay in memory for this visit */ } }
  return {
    loaded: false, prefs: DEFAULT_PREFS, history: [], session: 'off', sessionStartedAt: null, border: 'idle', activity: '', plan: null, blocked: [], log: [], confirm: null, chess: null, notice: null,

    async load() {
      if (get().loaded) return
      let stored: { prefs?: Partial<Prefs>; history?: HistoryEntry[] } = {}
      try { await dropOldSettings(); stored = ((await getSettingsRaw())[KEY] as typeof stored) ?? {} } catch { /* first run */ }
      const prefs: Prefs = { ...DEFAULT_PREFS, ...stored.prefs, chess: { ...DEFAULT_PREFS.chess, ...stored.prefs?.chess } }
      prefs.modules = prefs.modules.filter((m) => ALL_MODULES.includes(m))
      if (!/^#[0-9a-f]{6}$/i.test(prefs.color)) prefs.color = ''
      let history = Array.isArray(stored.history) ? stored.history : []
      // A run that was in flight when the page was refreshed or closed: record it honestly, never resume it silently.
      try {
        const raw = localStorage.getItem(RUN_KEY)
        if (raw) {
          const p = JSON.parse(raw) as Plan
          localStorage.removeItem(RUN_KEY)
          history = [entryOf({ ...p, outcome: 'interrupted', error: 'The page was refreshed or closed while this was running. Nothing was repeated.', endedAt: Date.now() }), ...history].slice(0, HISTORY_MAX)
        }
      } catch { /* ignore */ }
      set({ prefs, history, loaded: true, session: prefs.enabled ? 'ready' : 'off', sessionStartedAt: prefs.enabled ? Date.now() : null })
      void persist()
    },
    async setPrefs(patch) { set({ prefs: { ...get().prefs, ...patch, chess: { ...get().prefs.chess, ...patch.chess } } }); await persist() },
    async setEnabled(on) {
      if (!on) get().say('Bobo Control turned off')
      set({ prefs: { ...get().prefs, enabled: on }, session: on ? 'ready' : 'off', sessionStartedAt: on ? Date.now() : null })
      await persist()
    },
    startSession() { if (get().prefs.enabled && get().session === 'off') set({ session: 'ready', sessionStartedAt: Date.now() }) },
    endSession() { set({ session: 'off', sessionStartedAt: null, border: 'idle', activity: '' }) },
    async reset() { set({ prefs: DEFAULT_PREFS, history: [], session: 'off', sessionStartedAt: null, border: 'idle', activity: '', plan: null, blocked: [], log: [], chess: null, confirm: null, notice: null }); try { localStorage.removeItem(RUN_KEY) } catch { /* ignore */ } await persist() },
    pushHistory(p) { set({ history: [entryOf(p), ...get().history].slice(0, HISTORY_MAX) }); void persist() },
    async clearHistory() { set({ history: [] }); await persist() },
    say(line) { set({ log: [`${new Date().toLocaleTimeString()}  ${line}`, ...get().log].slice(0, 80) }) },
    set(p) { set(p as Partial<State>) },
  }
})

export function entryOf(p: Plan): HistoryEntry {
  return {
    id: p.id, goal: p.goal, outcome: p.outcome, at: p.startedAt ?? p.createdAt, ms: Math.max(0, (p.endedAt ?? Date.now()) - (p.startedAt ?? p.createdAt)), error: p.error,
    steps: p.steps.map((s) => ({ id: s.id, kind: s.kind, label: s.label, status: s.status, result: s.result, error: s.error, verification: s.verification })),
  }
}
/** A synchronous marker so a refresh mid-run can be reported afterwards. */
export const markRunning = (p: Plan | null) => { try { if (p) localStorage.setItem(RUN_KEY, JSON.stringify(p)); else localStorage.removeItem(RUN_KEY) } catch { /* ignore */ } }
